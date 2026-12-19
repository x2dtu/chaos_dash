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

/** Racers whose power is to borrow another one for the race; a copier gets what they borrowed. */
export const BORROWERS = new Set(["mysterybox", "echo", "standin"]);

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
    return this.tokensOf(player)[0] ?? null;
  }
  /** A player's tokens (any status) in their turn order. Usually one; an extra racer (Comeback Kid) makes two. */
  tokensOf(player: number): RacerId[] {
    return Object.values(this.race.racers)
      .filter((r) => r.owner === player)
      .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
      .map((r) => r.id);
  }
  /** Every token (any status) in seat order from the given player, each player's tokens in their order. */
  slots(fromPlayer?: number): RacerId[] {
    const n = this.s.players.length;
    const start = fromPlayer ?? this.race.order[0];
    const out: RacerId[] = [];
    for (let k = 0; k < n; k++) out.push(...this.tokensOf((start + k) % n));
    return out;
  }
  /** On-track racers in trigger order: the current racer, then the others clockwise (seat order). */
  order(): RacerId[] {
    const cur = this.race.current && this.race.racers[this.race.current] ? this.race.current : null;
    const all = this.slots(cur ? this.r(cur).owner : undefined);
    const i = cur ? all.indexOf(cur) : 0;
    return [...all.slice(i), ...all.slice(0, i)].filter((id) => this.onTrack(id));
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
    for (const g of rs.gained ?? []) if (!out.includes(g)) out.push(g);
    return out;
  }
  /**
   * Racers holding Static's power (its own, borrowed, gained, or a Mimic copying it). Uses raw powers, not
   * powersOf, so it can't recurse: a Static that is itself ahead of another Static still suppresses.
   */
  suppressors(): RacerId[] {
    return Object.values(this.race.racers)
      .filter((r) => r.status === "track")
      .filter((r) => {
        const own = this.ownPowers(r.id);
        if (own.includes("static")) return true;
        return own.includes("mimic") && !!r.copyOf && this.validMimicTarget(r.id, r.copyOf) && this.lentPowers(r.copyOf).includes("static");
      })
      .map((r) => r.id);
  }
  /** True if a Static behind this racer takes its powers away. */
  suppressed(id: RacerId): boolean {
    const rs = this.race.racers[id];
    if (!rs || rs.status !== "track") return false;
    return this.suppressors().some((h) => h !== id && this.r(h).pos < rs.pos);
  }
  /** Power ids a racer currently has: its own (see ownPowers) plus Mimic's live copy. */
  powersOf(id: RacerId): string[] {
    if (this.suppressed(id)) return [];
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
      const p = BORROWERS.has(m) && rs.extra ? rs.extra : m;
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
        if (this.race.boars?.length) this.takeBoars(ev.racer, ev.space);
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
  /** Roll a die for `roller` (null: no racer, e.g. a roll-off). Every roll goes through forceDie/afterDie hooks. */
  d6(roller: RacerId | null = null): number {
    let face = rollD6(this.s);
    for (const [holder, d] of [...this.powers()]) {
      const f = d.forceDie?.(this, holder, roller);
      if (f !== null && f !== undefined && f !== face) {
        this.log(`${this.poss(holder)} ${d.power}: ${roller ? `${this.poss(roller)} ${face}` : `the ${face}`} becomes a ${f}`, "power");
        this.used({ holder, power: d.id }, `force ${roller} ${f}`);
        face = f;
        break;
      }
    }
    for (const [holder, d] of [...this.powers()]) if (d.afterDie) face = d.afterDie(this, holder, roller, face);
    return face;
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
    const aimed = to;
    const finishing = to >= L;
    let redirect: Cause | undefined;
    if (!finishing) {
      const r2 = this.redirect(id, to);
      to = r2.space;
      redirect = r2.cause;
    }
    if (finishing) to = L;
    if (to === from && !redirect) return false;
    // Put back onto its starting space (Boulder): it still moved there and stops there (stars, rocks, stop powers).
    const passed = dir > 0 ? this.order().filter((o) => o !== id && this.r(o).pos > from && this.r(o).pos < to) : [];
    rs.pos = to;
    // Show where it was headed; a bump (Boulder) is logged right after.
    const what = text ?? `${this.causeText(cause)}${this.name(id)} moves ${n > 0 ? "+" : ""}${n} (${from} → ${finishing ? "finish" : redirect ? aimed : to})`;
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
    // A warp put straight back where it started (Boulder) still stops there; any other warp to its own space does nothing.
    if (to === from && (!r2.cause || space === from)) return false;
    rs.pos = to;
    this.log(text ?? `${this.causeText(cause)}${this.name(id)} warps to space ${to}`, src ? "track" : "power");
    this.emit({ t: "warped", racer: id, from, to, by: cause });
    this.used(cause, `warp ${id} ${from}->${to}`);
    if (r2.cause) this.used(r2.cause, `bump ${id} ${to}`);
    this.emit({ t: "stopped", racer: id, space: to, others: this.at(to, id), via: "warp", src });
    return true;
  }

  /**
   * Warp several racers to one space at the same time: all arrive before any stop is resolved.
   * `apart`: they don't count as stopping together (stops report no other racers).
   */
  groupWarp(ids: RacerId[], space: number, cause?: Cause, opts: { apart?: boolean; text?: string } = {}): RacerId[] {
    const to = Math.min(Math.max(0, space), this.track.length - 1);
    // Each arrival still obeys space rules like Boulder's (put on the space behind), so targets can differ.
    const plan = ids
      .filter((id) => this.onTrack(id))
      .map((id) => {
        const r2 = this.redirect(id, to);
        return { id, from: this.r(id).pos, at: r2.space, bump: r2.cause };
      })
      .filter((m) => m.at !== m.from || (m.bump && m.from !== to));
    if (!plan.length) return [];
    for (const m of plan) this.r(m.id).pos = m.at;
    this.log(opts.text ?? `${this.causeText(cause)}${plan.map((m) => this.name(m.id)).join(", ")} warp${plan.length === 1 ? "s" : ""} to space ${to}`, "power");
    for (const m of plan) this.emit({ t: "warped", racer: m.id, from: m.from, to: m.at, by: cause });
    this.used(cause, `gwarp ${plan.map((m) => m.id).join(",")} ${to}`);
    for (const m of plan)
      if (m.bump) {
        this.log(`${this.causeText(m.bump)}${this.name(m.id)} is bumped back to space ${m.at}`, "power");
        this.used(m.bump, `bump ${m.id} ${m.at}`);
      }
    for (const m of plan) this.emit({ t: "stopped", racer: m.id, space: m.at, others: opts.apart ? [] : this.at(m.at, m.id), via: "warp" });
    return plan.map((m) => m.id);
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
    this.dropBoars(id, false);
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
    if (!race.finishers.length) {
      for (const [holder, d] of [...this.powers()]) if (d.interceptFinish?.(this, holder, id)) return;
    }
    this.dropBoars(id, true);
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

  // ---------- boars (Rodeo) ----------
  boarPos(b: NonNullable<RaceState["boars"]>[number]): number {
    return b.rider && this.onTrack(b.rider) ? this.r(b.rider).pos : b.pos;
  }
  /** A rider leaves the track: knocked out, its boar stays on that space; finished, the boar leaves with it. */
  dropBoars(id: RacerId, finished: boolean) {
    const boars = this.race.boars;
    if (!boars) return;
    for (const b of boars) if (b.rider === id) {
      b.pos = this.r(id).pos;
      b.rider = null;
    }
    if (finished) this.race.boars = boars.filter((b) => !(b.rider === null && b.pos >= this.track.length));
  }
  /** A racer stopping on a boar's space takes it. */
  takeBoars(racer: RacerId, space: number) {
    for (const b of this.race.boars ?? []) {
      if (b.rider === racer || this.boarPos(b) !== space) continue;
      const prev = b.rider;
      if (prev && this.onTrack(prev)) b.pos = space;
      b.rider = racer;
      this.log(`🐗 ${this.name(racer)} takes the Boar${prev && this.onTrack(prev) ? ` from ${this.name(prev)}` : ""}!`, "power");
    }
  }
  ridesBoar(id: RacerId): number {
    return (this.race.boars ?? []).filter((b) => b.rider === id).length;
  }

  /** Stack a power on a racer for the rest of the race (Sponge). Before-race effects don't run mid-race. */
  gain(holder: RacerId, power: string, cause?: Cause) {
    const rs = this.r(holder);
    rs.gained = [...(rs.gained ?? []), power];
    const d = RACERS[power];
    this.log(`${this.causeText(cause)}${this.name(holder)} gains ${d.name.endsWith("s") ? d.name + "'" : d.name + "'s"} ${d.power}`, "power");
    this.used(cause, `gain ${holder} ${power}`);
  }

  /** Move 1 point from one player to another. Returns false (nothing happens) if the payer has none. */
  payPoint(from: number, to: number, text: string, cause: Cause): boolean {
    if (this.s.scores[from] < 1) return false;
    this.addPoints(from, -1, text, cause, "power");
    this.addPoints(to, 1, text, cause, "power");
    return true;
  }

  /** Call the race off now (Sore Loser): no more places are awarded. Racers already finished keep theirs. */
  cancelRace(text: string, cause?: Cause): never {
    this.log(text, "system", cause ? { power: cause } : undefined);
    this.race.cancelled = true;
    throw new RaceOver();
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
    const boars = this.ridesBoar(id);
    if (boars) {
      dist += 2 * boars;
      this.log(`🐗 Boar: +${2 * boars} to ${this.poss(id)} main move`, "power");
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
    let back = false;
    if (dist > 0) {
      for (const [holder, d, p] of [...this.powers()]) {
        if (!d.mainMoveReverses?.(this, holder, id)) continue;
        back = !back;
        this.log(`${this.poss(holder)} ${d.power}: ${this.poss(id)} main move goes ${back ? "backwards" : "forwards again"}`, "power");
        this.used({ holder, power: p }, `reverse ${id}`);
      }
    }
    this.drain();
    if (!this.onTrack(id)) return;
    if (dist === 0) this.log(`${this.name(id)} moves 0`, "move");
    this.move(id, back ? -dist : dist, "main");
    this.drain();
  }
}

// ---------- segments ----------

export function runSetup(c: Ctx) {
  // A player with two racers (Comeback Kid) sets their order: the first takes its turn, then the other.
  for (const p of c.race.order) {
    const toks = c.tokensOf(p);
    if (toks.length < 2) continue;
    const first = c.ask(p, {
      racer: toks[0],
      tag: "tokenOrder",
      prompt: "You have two racers this race. Which one takes its turn first?",
      options: toks.map((id) => ({ id, label: `${racerEmoji(id, c.r(id).partner)} ${c.name(id)} first` })),
    }, true);
    [first, ...toks.filter((t) => t !== first)].forEach((id, k) => (c.r(id).seq = k));
    c.log(`${c.pname(p)} races ${c.tokensOf(p).map((id) => c.name(id)).join(", then ")}`, "system");
  }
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
  let k = race.started ? race.normalIdx : 0;
  let t = race.started ? (race.normalTok ?? 0) + 1 : 0;
  race.started = true;
  for (let tries = 0; tries < 2 * n + 4; tries++) {
    const toks = c.tokensOf(race.order[k % n]);
    if (t >= toks.length) {
      k++;
      t = 0;
      continue;
    }
    const id = toks[t];
    if (c.onTrack(id)) {
      race.normalIdx = k % n;
      race.normalTok = t;
      return id;
    }
    t++;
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
    const trippedRoll = rs.tripped && c.powersOf(id).find((p) => RACERS[p]?.rollsWhileTripped?.(c, id));
    if (trippedRoll) {
      rs.tripped = false;
      race.turn.flags.trippedRoll = trippedRoll;
      c.log(`${c.poss(id)} ${RACERS[trippedRoll].power}: tripped, so ${c.name(id)} rolls double instead of skipping (and gets back up)`, "power");
      c.used({ holder: id, power: trippedRoll }, `trippedRoll ${id}`);
      c.drain();
      if (c.onTrack(id)) mainMove(c, id, true);
    } else if (rs.tripped) {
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
      // A last racer whose main move is skipped (Dash alone in the lead) can still end the race.
      if (skipped && c.onTrack(id) && canEndRace(c, id)) {
        const a = c.ask(rs.owner, {
          racer: id,
          tag: "lastRacer",
          prompt: `${c.name(id)} is the last racer on the track`,
          options: [endRaceOption(c), { id: "stay", label: "Keep racing" }],
        });
        if (a === "finishNow") endRace(c, id);
      }
      if (!skipped && c.onTrack(id)) mainMove(c, id);
    }
  }
  if (race.turn.face !== undefined) {
    c.emit({ t: "mainRolled", racer: id, face: race.turn.face });
    c.drain();
  }
  if (c.onTrack(id)) {
    c.emit({ t: "turnEnd", racer: id, startPos: race.turn.startPos, endPos: c.r(id).pos });
    c.drain();
  }
  race.turn = null;
}

/** The last racer on the track may end the race and take the next place, unless its own powers could still hurt it. */
function canEndRace(c: Ctx, id: RacerId): boolean {
  return c.order().length === 1 && !c.powersOf(id).some((p) => RACERS[p]?.riskyAlone?.(c, id));
}
function endRaceOption(c: Ctx): PendingOption {
  return { id: "finishNow", label: `🏁 End the race now (take ${ordinal(c.race.finishers.length + 1)})` };
}
function endRace(c: Ctx, id: RacerId) {
  c.log(`🏁 ${c.name(id)} is the last racer on the track and ends the race, crossing the line`, "move");
  c.finish(id);
}

function mainMove(c: Ctx, id: RacerId, rollOnly = false) {
  const race = c.race;
  const owner = c.r(id).owner;
  const alts: PendingOption[] = [];
  for (const p of rollOnly ? [] : c.powersOf(id)) {
    const d = RACERS[p];
    for (const o of d?.mainMoveAlternatives?.(c, id) ?? []) alts.push({ id: `alt:${p}:${o.id}`, label: o.label });
  }
  // A power like Bluffer's replaces the roll entirely (unless the racer must roll, e.g. Waddles while tripped).
  const canRoll = rollOnly || !alts.length || !c.powersOf(id).some((p) => RACERS[p]?.replacesRoll);
  const lastOne = canEndRace(c, id);
  const finishNow: PendingOption[] = lastOne ? [endRaceOption(c)] : [];
  const choice = c.ask(owner, {
    racer: id,
    tag: "roll",
    prompt: `${c.name(id)}: your main move`,
    options: [...(canRoll ? [{ id: "roll", label: "🎲 Roll the die" }] : []), ...alts, ...finishNow],
  }, canRoll || lastOne);
  if (choice === "finishNow") {
    endRace(c, id);
    return;
  }
  if (choice !== "roll") {
    const [, p, ...rest] = choice.split(":");
    RACERS[p].doAlternative!(c, id, rest.join(":"));
    return;
  }
  // Usually one die; Dicey rolls six.
  let nDice = 1;
  for (const p of c.powersOf(id)) nDice = Math.max(nDice, RACERS[p]?.mainDice?.(c, id) ?? 1);
  const rollAll = () => Array.from({ length: nDice }, () => c.d6(id));
  const showDice = (fs: number[]) => fs.map((f) => ({ racer: id, face: f }));
  let faces = rollAll();
  let face = faces[0];
  race.lastDie = { racer: id, face };
  c.log(`🎲 ${c.name(id)} rolls ${nDice > 1 ? faces.join(", ") : `a ${face}`}`, "die", { dice: showDice(faces) });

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
    let a = "keep";
    if (opts.length)
      a = c.ask(owner, {
        racer: id,
        tag: "reroll",
        prompt: `${c.name(id)} rolled ${nDice > 1 ? faces.join(", ") : `a ${face}`}. Keep it or reroll?`,
        options: [{ id: "keep", label: nDice > 1 ? "Keep these dice" : `Keep the ${face}` }, ...opts],
      });
    let key: string;
    if (a === "keep" || !a.startsWith("reroll:")) {
      // The roller is happy with it: other racers' powers may still force a reroll (once per turn each).
      let forced: string | null = null;
      for (const [holder, d, p] of [...c.powers()]) {
        const fk = `forceReroll:${holder}:${p}`;
        if (holder === id || !d.forceReroll || race.turn!.flags[fk]) continue;
        if (d.forceReroll(c, holder, id, face)) {
          race.turn!.flags[fk] = true;
          forced = `${holder}:${p}`;
          break;
        }
      }
      if (!forced) break;
      key = forced;
    } else {
      key = a.slice("reroll:".length);
      usedRerolls[key] = (usedRerolls[key] ?? 0) + 1;
    }
    total++;
    faces = rollAll();
    face = faces[0];
    race.lastDie = { racer: id, face, label: "reroll" };
    const src = RACERS[key.split(":")[1]];
    c.log(`🎲 ${c.name(id)} rerolls (${src?.power}): ${faces.join(", ")}`, "die", { dice: showDice(faces) });
    c.emit({ t: "rerolled", racer: id, source: key, n: total });
    c.drain();
    if (!c.onTrack(id)) return;
  }

  if (nDice === 1) {
    for (const p of c.powersOf(id)) {
      const d = RACERS[p];
      if (d?.adjustFace) face = d.adjustFace(c, id, face);
    }
    faces = [face];
  }
  race.turn!.face = face;
  race.turn!.faces = faces.slice();
  race.lastDie = { racer: id, face };
  // Every die counts as rolled for face triggers (each die is its own event, so two 6s trigger twice).
  faces.forEach((f, k) => c.emit({ t: "faceFinal", racer: id, face: f, ...(nDice > 1 ? { die: k } : {}) }));
  c.drain();
  if (race.turn!.mainCancelled || !c.onTrack(id)) return;
  let base: number | null = face;
  for (const p of c.powersOf(id)) {
    const d = RACERS[p];
    if (nDice > 1 && d?.pickFromDice) {
      base = d.pickFromDice(c, id, faces);
      break;
    }
    if (nDice === 1 && d?.extendRoll) {
      base = d.extendRoll(c, id, face);
      break;
    }
  }
  if (race.turn!.mainCancelled || !c.onTrack(id)) return;
  if (base === null) {
    race.turn!.mainCancelled = true;
    c.log(`${c.name(id)} doesn't move`, "move");
    return;
  }
  if (nDice > 1) race.turn!.face = base;
  face = base;
  const tr = race.turn!.flags.trippedRoll;
  if (typeof tr === "string") {
    c.log(`${c.poss(id)} ${RACERS[tr].power}: the ${face} is doubled to ${face * 2}`, "power");
    face *= 2;
  }
  c.mainMoveDistance(id, face);
}

export type { PowerHooks };
