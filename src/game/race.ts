// The race rules engine: event queue, trigger order, movement primitives, and the turn procedure.
//
// Resumable resolution: a "segment" (race setup, or one turn) runs as plain code. When a power needs a
// player's decision, `ask()` throws Pause. The match stores the segment's starting snapshot plus the
// answers given so far; on each answer it restores the snapshot and replays the segment deterministically
// (dice come from the seeded RNG stored in state). This lets choices pause anywhere, nested to any depth.

import type { PowerHooks, RacerDef } from "./defs";
import { racerEmoji, racerName } from "./names";
import { RACERS, ROSTER_IDS } from "./racers";
import { rollD6 } from "./rng";
import { FEATURES } from "./tracks/features";
import { getTrack } from "./tracks";
import type { Cause, LogEntry, MatchState, MoveKind, Pending, PendingOption, RaceEvent, RaceState, RacerId, RacerState } from "./types";

export class Pause {
  constructor(public pending: Pending) {}
}
export class RaceOver {}

/** Hard caps that guarantee termination. */
export const MAX_EVENTS_PER_CHAIN = 3000;
export const MAX_TURNS_PER_RACE = 250;

const ordinal = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

export class Ctx {
  askIdx = 0;
  queue: RaceEvent[] = [];
  seen = new Set<string>();
  processed = 0;
  overloaded = false;
  /**
   * AI look-ahead only: when answer number `at` is replayed, replace the RNG with `rng` (and drop scripted dice),
   * so what happens after the choice uses fresh dice rather than the real upcoming ones.
   */
  reseed?: { at: number; rng: number };

  constructor(
    public s: MatchState,
    public answers: string[],
  ) {}

  // ---------- lookups ----------
  get race(): RaceState {
    return this.s.race!;
  }
  get track() {
    return getTrack(this.s.settings.trackId);
  }
  r(id: RacerId): RacerState {
    return this.race.racers[id];
  }
  def(power: string): RacerDef {
    return RACERS[power];
  }
  name(id: RacerId): string {
    return racerName(id, this.s.race?.racers[id]?.partner);
  }
  /** Possessive: "Jitters'" / "Pep's". */
  poss(id: RacerId): string {
    const n = this.name(id);
    return n.endsWith("s") ? `${n}'` : `${n}'s`;
  }
  pname(p: number): string {
    return this.s.players[p]?.name ?? `P${p + 1}`;
  }
  onTrack(id: RacerId | null | undefined): boolean {
    return !!id && this.race.racers[id]?.status === "track";
  }
  racerOf(player: number): RacerId | null {
    for (const r of Object.values(this.race.racers)) if (r.owner === player) return r.id;
    return null;
  }
  /** On-track racers in trigger order: the current player's racer, then the others clockwise. */
  order(): RacerId[] {
    const n = this.s.players.length;
    const start = this.race.current ? this.r(this.race.current).owner : this.race.order[0];
    const out: RacerId[] = [];
    for (let k = 0; k < n; k++) {
      const id = this.racerOf((start + k) % n);
      if (id && this.onTrack(id)) out.push(id);
    }
    return out;
  }
  /** On-track racers on `space`, excluding `except`. */
  at(space: number, except?: RacerId): RacerId[] {
    return this.order().filter((id) => id !== except && this.r(id).pos === space);
  }
  leaders(): RacerId[] {
    const ids = this.order();
    if (!ids.length) return [];
    const max = Math.max(...ids.map((id) => this.r(id).pos));
    return ids.filter((id) => this.r(id).pos === max);
  }
  lastPlace(): RacerId[] {
    const ids = this.order();
    if (!ids.length) return [];
    const min = Math.min(...ids.map((id) => this.r(id).pos));
    return ids.filter((id) => this.r(id).pos === min);
  }
  alone(id: RacerId): boolean {
    return this.at(this.r(id).pos, id).length === 0;
  }
  isCurrentTurn(id: RacerId): boolean {
    return this.race.turn?.racer === id;
  }
  /** Racers nobody drafted this match. */
  unusedDeck(): RacerId[] {
    const drafted = new Set(this.s.draft.hands.flat());
    return ROSTER_IDS.filter((id) => !drafted.has(id));
  }
  mem<T = unknown>(holder: RacerId, key: string): T | undefined {
    return this.r(holder).mem[key] as T | undefined;
  }
  setMem(holder: RacerId, key: string, v: unknown) {
    this.r(holder).mem[key] = v;
  }
  /** Power ids a racer has of its own: its racer, its Tag Team partner, and any borrowed power. */
  ownPowers(id: RacerId): string[] {
    const rs = this.r(id);
    const out = [rs.id];
    if (rs.partner) out.push(rs.partner);
    if (rs.extra && !out.includes(rs.extra)) out.push(rs.extra);
    return out;
  }
  /** Power ids a racer currently has: its own (see ownPowers) plus Mimic's live copy. */
  powersOf(id: RacerId): string[] {
    const out = this.ownPowers(id);
    const rs = this.r(id);
    if (out.includes("mimic") && rs.copyOf && this.validMimicTarget(id, rs.copyOf)) {
      for (const p of this.lentPowers(rs.copyOf)) if (!out.includes(p)) out.push(p);
    }
    return out;
  }
  has(id: RacerId, power: string): boolean {
    return this.powersOf(id).includes(power);
  }
  /**
   * The powers a racer would lend to a copier (Mimic): its racer's power and its partner's, with a
   * borrower (Mystery Box, Echo) replaced by what it borrowed. Mimic itself lends nothing.
   */
  lentPowers(id: RacerId): string[] {
    const rs = this.r(id);
    const out: string[] = [];
    for (const m of [rs.id, rs.partner]) {
      if (!m) continue;
      const p = (m === "mysterybox" || m === "echo") && rs.extra ? rs.extra : m;
      if (p !== "mimic" && !out.includes(p)) out.push(p);
    }
    return out;
  }
  /** Lent powers' names, for prompts and the log: "Showboat" or "Ha-Ha! + Long Strides". */
  lentPowerNames(id: RacerId): string {
    return this.lentPowers(id)
      .map((p) => RACERS[p].power)
      .join(" + ");
  }
  mimicCandidates(id: RacerId): RacerId[] {
    const leaders = this.leaders();
    return leaders.filter((l) => l !== id && this.lentPowers(l).length > 0);
  }
  validMimicTarget(id: RacerId, target: RacerId): boolean {
    return this.onTrack(id) && this.onTrack(target) && this.mimicCandidates(id).includes(target);
  }
  /** Iterate (holder, power def) in trigger order. */
  *powers(): Generator<[RacerId, RacerDef, string]> {
    for (const holder of this.order()) {
      for (const p of this.powersOf(holder)) {
        const d = RACERS[p];
        if (d && this.onTrack(holder)) yield [holder, d, p];
      }
    }
  }

  // ---------- choices ----------
  /** Ask a player to pick an option. A single option is chosen automatically unless `force` is set. */
  ask(player: number, p: Omit<Pending, "player">, force = false): string {
    if (p.options.length === 1 && !force) return p.options[0].id;
    const i = this.askIdx++;
    if (i < this.answers.length) {
      if (this.reseed && i === this.reseed.at) {
        this.s.rng = this.reseed.rng;
        this.s.script = [];
      }
      return this.answers[i];
    }
    throw new Pause({ player, ...p });
  }
  yesNo(holder: RacerId, tag: string, prompt: string, yes = "Yes", no = "No"): boolean {
    return (
      this.ask(this.r(holder).owner, {
        racer: holder,
        tag,
        prompt,
        options: [
          { id: "yes", label: yes },
          { id: "no", label: no },
        ],
      }) === "yes"
    );
  }
  chooseRacer(holder: RacerId, tag: string, prompt: string, ids: RacerId[], skip?: string): RacerId | null {
    const options: PendingOption[] = ids.map((id) => ({ id, label: `${RACERS[id].emoji} ${this.name(id)} (space ${this.r(id).pos})` }));
    if (skip) options.unshift({ id: "skip", label: skip });
    if (!options.length) return null;
    const a = this.ask(this.r(holder).owner, { racer: holder, tag, prompt, options });
    return a === "skip" ? null : a;
  }

  // ---------- log ----------
  log(text: string, kind = "power", extra?: Pick<LogEntry, "dice" | "points" | "power" | "turnOf">) {
    const pos: Record<RacerId, number | null> = {};
    const tripped: RacerId[] = [];
    for (const r of Object.values(this.race.racers)) {
      pos[r.id] = r.status === "track" ? r.pos : r.status === "finished" ? this.track.length : null;
      if (r.tripped && r.status === "track") tripped.push(r.id);
    }
    this.s.log.push({ i: this.s.log.length, race: this.race.index, text, kind, snap: { pos, tripped }, ...extra });
  }

  // ---------- events ----------
  emit(ev: RaceEvent) {
    this.queue.push(ev);
  }
  used(cause: Cause | undefined, what: string) {
    if (!cause) return;
    // Attribute the effect just logged to this power (for the on-screen callout).
    const last = this.s.log[this.s.log.length - 1];
    if (last && last.race === this.race.index && !last.power && last.kind !== "turn") last.power = { holder: cause.holder, power: cause.power };
    this.emit({ t: "powerUsed", holder: cause.holder, power: cause.power, what });
  }
  /** Resolve queued events until empty. Track effects first, then racers in trigger order. */
  drain() {
    while (this.queue.length) {
      if (++this.processed > MAX_EVENTS_PER_CHAIN) {
        if (!this.overloaded) this.log("Chaos overload! The chain is cut short.", "system");
        this.overloaded = true;
        this.queue.length = 0;
        return;
      }
      const ev = this.queue.shift()!;
      this.refreshMimics();
      if (ev.t === "stopped" && this.onTrack(ev.racer) && this.r(ev.racer).pos === ev.space) {
        const feats = this.track.spaces[ev.space] ?? {};
        for (const [k, v] of Object.entries(feats)) {
          const f = FEATURES[k];
          if (!f?.onStop) continue;
          const key = `track|${k}|${JSON.stringify(ev)}`;
          if (this.seen.has(key)) continue;
          this.seen.add(key);
          f.onStop(this, ev.racer, v, ev);
        }
      }
      for (const [holder, d, p] of [...this.powers()]) {
        if (!d.onEvent || !this.onTrack(holder)) continue;
        const key = `${holder}|${p}|${JSON.stringify(ev)}`;
        if (this.seen.has(key)) {
          // Exact repeat inside one chain: a loop. It has already run once, so stop here.
          continue;
        }
        this.seen.add(key);
        d.onEvent(this, holder, ev);
      }
    }
  }
  /** Mimic follows the lead. Asks the owner to pick when the lead is tied. */
  refreshMimics() {
    for (const id of this.order()) {
      const rs = this.r(id);
      if (!this.ownPowers(id).includes("mimic")) continue;
      const cands = this.mimicCandidates(id);
      // Ask whenever a tie forms or the group of tied leaders changes, even if the current copy is still among them.
      const setKey = cands.slice().sort().join(",");
      const askedFor = this.mem<string>(id, "mimic:tie");
      let next: RacerId | null = null;
      if (cands.length > 1 && askedFor !== setKey) {
        this.setMem(id, "mimic:tie", setKey);
        const ordered = rs.copyOf && cands.includes(rs.copyOf) ? [rs.copyOf, ...cands.filter((c) => c !== rs.copyOf)] : cands;
        next = this.ask(this.r(id).owner, {
          racer: id,
          tag: "mimic",
          prompt: `${this.name(id)}: the lead is tied. Whose power do you copy?`,
          options: ordered.map((o) => ({
            id: o,
            label: `${racerEmoji(o, this.r(o).partner)} ${this.name(o)}: ${this.lentPowerNames(o)}${o === rs.copyOf ? " (current)" : ""}`,
          })),
        });
      } else if (rs.copyOf && cands.includes(rs.copyOf)) next = rs.copyOf;
      else if (cands.length === 1) next = cands[0];
      else if (cands.length > 1) next = cands[0];
      if (cands.length <= 1) this.setMem(id, "mimic:tie", undefined);
      if (next !== (rs.copyOf ?? null)) {
        rs.copyOf = next;
        if (next)
          this.log(`${this.name(id)} now copies ${this.poss(next)} ${this.lentPowerNames(next)}`, "power", {
            power: { holder: id, power: "mimic" },
          });
        else this.log(`${this.name(id)} has no one to copy`, "power");
      }
    }
  }

  // ---------- effects ----------
  d6(): number {
    return rollD6(this.s);
  }
  causeText(cause?: Cause) {
    return cause ? `${this.poss(cause.holder)} ${RACERS[cause.power].power}: ` : "";
  }

  /**
   * Move a racer n spaces (negative = backward). Returns true if it actually changed spaces.
   * Moving 0 is not a move and triggers nothing.
   */
  move(id: RacerId, n: number, kind: MoveKind, cause?: Cause, text?: string): boolean {
    if (!this.onTrack(id) || n === 0) return false;
    const rs = this.r(id);
    const L = this.track.length;
    const from = rs.pos;
    const dir = Math.sign(n);
    let raw: number;
    if (this.powersOf(id).some((p) => RACERS[p]?.hops)) {
      // Leapfrog: occupied spaces don't count as steps.
      let p = from;
      let left = Math.abs(n);
      while (left > 0) {
        p += dir;
        if (p <= 0) {
          p = 0;
          break;
        }
        if (p < L && this.at(p, id).length) continue;
        left--;
      }
      raw = p;
    } else raw = from + n;

    if (raw > L) {
      for (const [holder, d, p] of this.powers()) {
        if (holder !== id && d.blocksOvershoot?.(this, holder, id)) {
          this.log(`${this.causeText({ holder, power: p })}${this.name(id)} would overshoot the finish and doesn't move`, "power");
          this.used({ holder, power: p }, `block ${id} ${from}`);
          return false;
        }
      }
    }
    let to = Math.max(0, raw);
    const finishing = to >= L;
    let redirect: Cause | undefined;
    if (!finishing) {
      const r2 = this.redirect(id, to);
      to = r2.space;
      redirect = r2.cause;
    }
    if (finishing) to = L;
    if (to === from) {
      if (redirect) {
        this.log(`${this.causeText(redirect)}${this.name(id)} can't get onto space ${from + n} and stays put`, "power");
        this.used(redirect, `block ${id} ${from}`);
      }
      return false;
    }
    const passed = dir > 0 ? this.order().filter((o) => o !== id && this.r(o).pos > from && this.r(o).pos < to) : [];
    rs.pos = to;
    const what = text ?? `${this.causeText(cause)}${this.name(id)} moves ${n > 0 ? "+" : ""}${n} (${from} → ${finishing ? "finish" : to})`;
    this.log(what, kind === "main" ? "move" : kind === "arrow" ? "track" : "power");
    this.emit({ t: "moved", racer: id, from, to, passed, kind, by: cause });
    this.used(cause, `move ${id} ${from}->${to}`);
    if (redirect) {
      this.log(`${this.causeText(redirect)}${this.name(id)} is bumped back to space ${to}`, "power");
      this.used(redirect, `bump ${id} ${to}`);
    }
    if (finishing) this.finish(id);
    else this.emit({ t: "stopped", racer: id, space: to, others: this.at(to, id), via: "move" });
    return true;
  }

  private redirect(mover: RacerId, space: number): { space: number; cause?: Cause } {
    for (const [holder, d, p] of this.powers()) {
      if (holder === mover || !d.redirectArrival) continue;
      const s2 = d.redirectArrival(this, holder, mover, space);
      if (s2 !== null && s2 !== space) return { space: Math.max(0, s2), cause: { holder, power: p } };
    }
    return { space };
  }

  /** Place a racer directly on a space. Not a move, but it is stopping there. */
  /** `src` names the track feature doing the warp (e.g. "whirl"), so it can tell its own arrivals apart. */
  warp(id: RacerId, space: number, cause?: Cause, text?: string, src?: string): boolean {
    if (!this.onTrack(id)) return false;
    const rs = this.r(id);
    const from = rs.pos;
    let to = Math.min(Math.max(0, space), this.track.length - 1);
    const r2 = this.redirect(id, to);
    to = r2.space;
    if (to === from) return false;
    rs.pos = to;
    this.log(text ?? `${this.causeText(cause)}${this.name(id)} warps to space ${to}`, src ? "track" : "power");
    this.emit({ t: "warped", racer: id, from, to, by: cause });
    this.used(cause, `warp ${id} ${from}->${to}`);
    if (r2.cause) this.used(r2.cause, `bump ${id} ${to}`);
    this.emit({ t: "stopped", racer: id, space: to, others: this.at(to, id), via: "warp", src });
    return true;
  }

  /** Swap two racers' spaces (both warp). */
  swap(a: RacerId, b: RacerId, cause?: Cause): boolean {
    if (!this.onTrack(a) || !this.onTrack(b)) return false;
    const pa = this.r(a).pos;
    const pb = this.r(b).pos;
    if (pa === pb) return false;
    this.r(a).pos = pb;
    this.r(b).pos = pa;
    this.log(`${this.causeText(cause)}${this.name(a)} and ${this.name(b)} swap places (${pa} ↔ ${pb})`, "power");
    this.emit({ t: "warped", racer: a, from: pa, to: pb, by: cause });
    this.emit({ t: "warped", racer: b, from: pb, to: pa, by: cause });
    this.used(cause, `swap ${a} ${b}`);
    this.emit({ t: "stopped", racer: a, space: pb, others: this.at(pb, a), via: "warp" });
    this.emit({ t: "stopped", racer: b, space: pa, others: this.at(pa, b), via: "warp" });
    return true;
  }

  trip(id: RacerId, cause?: Cause, text?: string): boolean {
    if (!this.onTrack(id)) return false;
    const rs = this.r(id);
    if (rs.tripped) return false;
    rs.tripped = true;
    this.log(text ?? `${this.causeText(cause)}${this.name(id)} trips!`, cause ? "power" : "track");
    this.emit({ t: "tripped", racer: id });
    this.used(cause, `trip ${id} ${rs.pos}`);
    return true;
  }

  knockOut(id: RacerId, cause?: Cause, text?: string): boolean {
    if (!this.onTrack(id)) return false;
    const rs = this.r(id);
    rs.status = "out";
    rs.tripped = false;
    this.race.knockouts.push(id);
    this.log(text ?? `${this.causeText(cause)}${this.name(id)} is knocked out of the race!`, "power");
    this.emit({ t: "knockedOut", racer: id });
    this.used(cause, `ko ${id}`);
    return true;
  }

  addPoints(player: number, n: number, text: string, cause?: Cause, kind = "points") {
    if (!n) return;
    this.s.scores[player] += n;
    const source = kind === "track" ? "star" : cause ? "power" : "place";
    this.log(`${text} (${n > 0 ? "+" : ""}${n} pt${Math.abs(n) === 1 ? "" : "s"} for ${this.pname(player)})`, kind, {
      points: { player, n, source, power: cause?.power },
    });
    this.used(cause, `points ${player} ${n} ${this.s.scores[player]}`);
  }

  extraTurn(id: RacerId, cause: Cause | undefined, text: string) {
    this.race.extraTurns.push(id);
    this.log(text, "power");
    this.used(cause, `turn ${id} ${this.race.extraTurns.length}`);
  }

  /** A racer crosses the finish line. Throws RaceOver once 2nd place is taken. */
  finish(id: RacerId) {
    const race = this.race;
    const rs = this.r(id);
    if (rs.status !== "track") return;
    rs.status = "finished";
    rs.tripped = false;
    const place = race.finishers.length + 1;
    rs.place = place;
    race.finishers.push(id);
    const pts = this.s.scoring.places[race.index]?.[place - 1] ?? 0;
    this.log(`🏁 ${this.name(id)} finishes ${ordinal(place)}!`, "system");
    this.addPoints(rs.owner, pts, `${this.name(id)} takes ${ordinal(place)}`);
    this.emit({ t: "finished", racer: id, place });
    for (const [holder, d] of [...this.powers()]) d.afterFinish?.(this, holder, id, place);
    if (place >= 2) throw new RaceOver();
  }

  /** Give a racer a borrowed power for this race; runs its "before my race" effect if it has one. */
  adopt(holder: RacerId, power: string) {
    const rs = this.r(holder);
    const base = rs.id;
    rs.extra = power;
    this.log(`${this.name(holder)} gains ${RACERS[power].name.endsWith("s") ? RACERS[power].name + "'" : RACERS[power].name + "'s"} ${RACERS[power].power}`, "power", { power: { holder, power: base } });
    RACERS[power].beforeRace?.(this, holder);
  }

  // ---------- main move ----------
  /** Main move with a fixed base distance (after the roll, or "move 5 instead"). Applies modifiers. */
  mainMoveDistance(id: RacerId, base: number) {
    let dist = base;
    for (const p of this.powersOf(id)) {
      const d = RACERS[p];
      if (d?.ownDistance) dist = d.ownDistance(this, id, dist);
    }
    for (const [holder, d, p] of [...this.powers()]) {
      if (!d.mainMoveModifier) continue;
      const m = d.mainMoveModifier(this, holder, id);
      if (!m) continue;
      dist += m;
      this.log(`${this.poss(holder)} ${d.power}: ${m > 0 ? "+" : ""}${m} to ${this.poss(id)} main move`, "power");
      this.used({ holder, power: p }, `mod ${id} ${m}`);
    }
    dist = Math.max(0, dist);
    this.drain();
    if (!this.onTrack(id)) return;
    if (dist === 0) this.log(`${this.name(id)} moves 0`, "move");
    this.move(id, dist, "main");
    this.drain();
  }
}

// ---------- segments ----------

export function runSetup(c: Ctx) {
  for (const holder of c.order()) {
    for (const p of c.powersOf(holder)) {
      RACERS[p]?.beforeRace?.(c, holder);
      c.drain();
    }
  }
  c.race.setupDone = true;
}

function nextTurnRacer(c: Ctx): RacerId | null {
  const race = c.race;
  while (race.extraTurns.length) {
    const x = race.extraTurns.shift()!;
    if (c.onTrack(x)) return x;
  }
  const n = race.order.length;
  let k = race.started ? race.normalIdx + 1 : 0;
  race.started = true;
  for (let tries = 0; tries < n; tries++, k++) {
    const id = c.racerOf(race.order[k % n]);
    if (id && c.onTrack(id)) {
      race.normalIdx = k % n;
      return id;
    }
  }
  return null;
}

export function runTurn(c: Ctx) {
  const race = c.race;
  const id = nextTurnRacer(c);
  if (!id) {
    race.over = true;
    return;
  }
  const rs = c.r(id);
  race.current = id;
  race.turnCount++;
  race.turn = { racer: id, startPos: rs.pos, flags: {} };
  c.seen.clear();
  c.log(`${c.poss(id)} turn (${c.pname(rs.owner)})`, "turn", { turnOf: id });
  c.refreshMimics();
  c.emit({ t: "turnStart", racer: id });
  for (const [holder, d] of [...c.powers()]) d.turnStart?.(c, holder, id);
  c.drain();

  // "Before my main move" powers: own first, then others in trigger order; each at most once per turn.
  for (const [holder, d, p] of [...c.powers()]) {
    if (!d.beforeMainMove) continue;
    const key = `bmm:${holder}:${p}`;
    if (race.turn.flags[key] || !c.onTrack(holder)) continue;
    race.turn.flags[key] = true;
    d.beforeMainMove(c, holder, id);
    c.drain();
  }

  if (c.onTrack(id)) {
    if (rs.tripped) {
      rs.tripped = false;
      c.log(`${c.name(id)} is tripped and skips the main move (gets back up)`, "move");
    } else {
      let skipped = false;
      for (const [holder, d, p] of [...c.powers()]) {
        if (d.skipMainMove?.(c, holder, id)) {
          c.log(`${c.poss(holder)} ${d.power}: ${c.name(id)} skips the main move`, "power");
          c.used({ holder, power: p }, `skip ${id}`);
          skipped = true;
          break;
        }
      }
      c.drain();
      if (!skipped && c.onTrack(id)) mainMove(c, id);
    }
  }
  if (c.onTrack(id)) {
    c.emit({ t: "turnEnd", racer: id, startPos: race.turn.startPos, endPos: c.r(id).pos });
    c.drain();
  }
  race.turn = null;
}

function mainMove(c: Ctx, id: RacerId) {
  const race = c.race;
  const owner = c.r(id).owner;
  const alts: PendingOption[] = [];
  for (const p of c.powersOf(id)) {
    const d = RACERS[p];
    for (const o of d?.mainMoveAlternatives?.(c, id) ?? []) alts.push({ id: `alt:${p}:${o.id}`, label: o.label });
  }
  const choice = c.ask(owner, {
    racer: id,
    tag: "roll",
    prompt: `${c.name(id)}: your main move`,
    options: [{ id: "roll", label: "🎲 Roll the die" }, ...alts],
  }, true);
  if (choice !== "roll") {
    const [, p, ...rest] = choice.split(":");
    RACERS[p].doAlternative!(c, id, rest.join(":"));
    return;
  }
  let face = c.d6();
  race.lastDie = { racer: id, face };
  c.log(`🎲 ${c.name(id)} rolls a ${face}`, "die", { dice: [{ racer: id, face }] });

  const usedRerolls: Record<string, number> = {};
  let total = 0;
  for (;;) {
    const opts: PendingOption[] = [];
    for (const [holder, d, p] of c.powers()) {
      const g = d.rerollGrants?.(c, holder, id) ?? 0;
      const key = `${holder}:${p}`;
      const left = g - (usedRerolls[key] ?? 0);
      if (left > 0) opts.push({ id: `reroll:${key}`, label: `🎲 Reroll (${d.power}${left > 1 ? `, ${left} left` : ""})` });
    }
    if (!opts.length) break;
    const a = c.ask(owner, {
      racer: id,
      tag: "reroll",
      prompt: `${c.name(id)} rolled a ${face}. Keep it or reroll?`,
      options: [{ id: "keep", label: `Keep the ${face}` }, ...opts],
    });
    if (a === "keep" || !a.startsWith("reroll:")) break;
    const key = a.slice("reroll:".length);
    usedRerolls[key] = (usedRerolls[key] ?? 0) + 1;
    total++;
    face = c.d6();
    race.lastDie = { racer: id, face, label: "reroll" };
    const src = RACERS[key.split(":")[1]];
    c.log(`🎲 ${c.name(id)} rerolls (${src?.power}): ${face}`, "die", { dice: [{ racer: id, face }] });
    c.emit({ t: "rerolled", racer: id, source: key, n: total });
    c.drain();
    if (!c.onTrack(id)) return;
  }

  for (const p of c.powersOf(id)) {
    const d = RACERS[p];
    if (d?.adjustFace) face = d.adjustFace(c, id, face);
  }
  race.turn!.face = face;
  race.lastDie = { racer: id, face };
  c.emit({ t: "faceFinal", racer: id, face });
  c.drain();
  if (race.turn!.mainCancelled || !c.onTrack(id)) return;
  c.mainMoveDistance(id, face);
}

export type { PowerHooks };
