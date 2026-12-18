// Match flow: draft → secret pick → race → results, repeated, then the final scores.
// Pure and server-authoritative: applyAction validates and mutates; viewFor redacts for each viewer.

import { Ctx, MAX_TURNS_PER_RACE, Pause, RaceOver, runSetup, runTurn } from "./race";
import { racerEmoji, racerName } from "./names";
import { RACERS, ROSTER_IDS } from "./racers";
import { rollD6, shuffle } from "./rng";
import { DEFAULT_TRACK, TRACKS } from "./tracks";
import type { Action, MatchSettings, MatchState, MatchView, PlayerInfo, PointsBreakdown, RaceResult, RacerId, RacerState, ScoringConfig } from "./types";

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

/** Default scoring. Edit here to rebalance. */
export const DEFAULT_SCORING: ScoringConfig = {
  places: [
    [4, 2],
    [6, 3],
  ],
  star: 1,
};

export function clampSettings(raw: Partial<MatchSettings>): MatchSettings {
  const trackId = typeof raw.trackId === "string" && TRACKS[raw.trackId] ? raw.trackId : DEFAULT_TRACK;
  return { trackId, races: 2, slowAi: raw.slowAi !== false, duo: raw.duo === true };
}

/**
 * Roll-off: everyone rolls; players tied for the highest roll again until one is highest.
 * Returns each round's rolls (0 = didn't roll) and the winner.
 */
export function rolloff(s: MatchState, players: number[]): { rounds: number[][]; winner: number } {
  const rounds: number[][] = [];
  let live = players.slice();
  for (let guard = 0; guard < 100; guard++) {
    const row = s.players.map(() => 0);
    for (const p of live) row[p] = rollD6(s);
    rounds.push(row);
    const max = Math.max(...live.map((p) => row[p]));
    const top = live.filter((p) => row[p] === max);
    if (top.length === 1) return { rounds, winner: top[0] };
    live = top;
  }
  return { rounds, winner: live[0] };
}

function syslog(s: MatchState, text: string, kind = "system", extra?: { intro?: boolean }) {
  s.log.push({ i: s.log.length, race: s.race?.index ?? -1, text, kind, ...extra });
}

export function createMatch(players: PlayerInfo[], settings: MatchSettings, seed: number, script: number[] = []): MatchState {
  const n = players.length;
  const s: MatchState = {
    id: `${(seed >>> 0).toString(36)}-${Date.now().toString(36)}`,
    players,
    settings: clampSettings(settings),
    scoring: DEFAULT_SCORING,
    phase: "draft",
    scores: players.map(() => 0),
    draft: { revealed: [], rolloff: [], order: [], pickIdx: 0, hands: players.map(() => []) },
    used: players.map(() => []),
    picks: players.map(() => null),
    race: null,
    results: [],
    ready: players.map(() => false),
    pending: null,
    seg: null,
    log: [],
    rng: seed >>> 0,
    script,
    winners: [],
  };
  const perPlayer = s.settings.races * pickCount(s);
  s.draft.revealed = shuffle(s, ROSTER_IDS).slice(0, perPlayer * n);
  const ro = rolloff(
    s,
    players.map((_, i) => i),
  );
  s.draft.rolloff = ro.rounds;
  const forward = players.map((_, k) => (ro.winner + k) % n);
  for (let r = 0; r < perPlayer; r++) s.draft.order.push(...(r % 2 === 0 ? forward : forward.slice().reverse()));
  syslog(s, `Draft roll-off: ${s.players[ro.winner].name} drafts first`);
  return s;
}

export function draftOptions(s: MatchState): RacerId[] {
  const taken = new Set(s.draft.hands.flat());
  return s.draft.revealed.filter((id) => !taken.has(id));
}

/** Racers each player sends into a race: 1, or 2 combined in Tag Team mode. */
export function pickCount(s: Pick<MatchState, "settings">): number {
  return s.settings.duo ? 2 : 1;
}

export function pickOptions(s: MatchState, p: number): RacerId[] {
  return s.draft.hands[p].filter((id) => !s.used[p].includes(id));
}

function startPickPhase(s: MatchState) {
  s.phase = "pick";
  s.picks = s.players.map(() => null);
  for (let p = 0; p < s.players.length; p++) {
    const opts = pickOptions(s, p);
    if (opts.length === pickCount(s)) s.picks[p] = opts; // no choice left: picked for you
  }
  maybeStartRace(s);
}

function maybeStartRace(s: MatchState) {
  if (s.picks.some((p) => !p)) return;
  startRace(s);
}

function startRace(s: MatchState) {
  const index = s.results.length;
  const n = s.players.length;
  let first: number;
  let rounds: number[][] | undefined;
  if (index === 0) {
    const ro = rolloff(
      s,
      s.players.map((_, i) => i),
    );
    first = ro.winner;
    rounds = ro.rounds;
  } else first = s.results[index - 1].farthestBehind;
  const racers: Record<RacerId, RacerState> = {};
  for (let p = 0; p < n; p++) {
    const [id, partner] = s.picks[p]!;
    s.used[p].push(...s.picks[p]!);
    racers[id] = { id, owner: p, pos: 0, status: "track", tripped: false, mem: {}, ...(partner ? { partner } : {}) };
  }
  // Comeback Kid: after its first race it races again, as an extra racer for whoever ended that race with it.
  for (const res of s.results) {
    const pl = res.places.find((x) => x.racer === "comebackkid" || x.partner === "comebackkid");
    if (pl && !racers.comebackkid) racers.comebackkid = { id: "comebackkid", owner: pl.owner, pos: 0, status: "track", tripped: false, mem: {}, seq: 1 };
  }
  const lineupOf = (p: number) => Object.values(racers).filter((r) => r.owner === p);
  s.race = {
    index,
    order: s.players.map((_, k) => (first + k) % n),
    rolloff: rounds,
    racers,
    normalIdx: 0,
    extraTurns: [],
    current: null,
    turn: null,
    turnCount: 0,
    setupDone: false,
    started: false,
    finishers: [],
    knockouts: [],
    over: false,
  };
  s.phase = "race";
  syslog(s, `Race ${index + 1} begins! ${s.players[first].name} goes first.`, "system", { intro: true });
  syslog(
    s,
    "Lineup: " +
      s.race.order.flatMap((p) => lineupOf(p).map((r) => `${racerEmoji(r.id, r.partner)} ${racerName(r.id, r.partner)} (${s.players[p].name})`)).join(", "),
  );
  advance(s);
}

// ---------- segments (resumable race resolution) ----------

function strip(s: MatchState): string {
  return JSON.stringify({ ...s, seg: null, pending: null, log: [] });
}

export function runSegment(s: MatchState, kind: "setup" | "turn", reseed?: Ctx["reseed"]) {
  if (!s.seg) s.seg = { kind, snap: strip(s), logLen: s.log.length, answers: [] };
  const c = new Ctx(s, s.seg.answers);
  c.reseed = reseed;
  try {
    if (s.seg.kind === "setup") runSetup(c);
    else runTurn(c);
    s.seg = null;
    s.pending = null;
  } catch (e) {
    if (e instanceof Pause) {
      s.pending = e.pending;
      return;
    }
    s.seg = null;
    s.pending = null;
    if (e instanceof RaceOver) {
      s.race!.over = true;
      return;
    }
    // A bug in a power must not freeze the room: report it and carry on with the next turn.
    if (!reseed) console.error("[engine] error during", kind, e);
    syslog(s, `⚠ Engine error: ${(e as Error)?.message ?? e}`);
    if (!s.race!.setupDone) s.race!.setupDone = true;
    s.race!.turn = null;
  }
}

/** Rewind the paused segment to its snapshot and record one more answer; the next run replays it. */
function rewindSegment(s: MatchState, option: string) {
  const seg = s.seg!;
  const log = s.log;
  Object.assign(s, JSON.parse(seg.snap));
  seg.answers.push(option);
  s.seg = seg;
  s.log = log.slice(0, seg.logLen);
  s.pending = null;
}

/** Replay the paused segment with one more answer (without advancing further). Used by the sandbox. */
export function resumeSegment(s: MatchState, option: string) {
  rewindSegment(s, option);
  runSegment(s, s.seg!.kind);
}

function positionSig(race: NonNullable<MatchState["race"]>): string {
  return Object.values(race.racers)
    .map((r) => `${r.pos}${r.status[0]}`)
    .join(",");
}

function afterTurn(s: MatchState) {
  const race = s.race!;
  if (s.pending || race.over) return;
  const live = Object.values(race.racers).filter((r) => r.status === "track").length;
  if (!live) {
    race.over = true;
    return;
  }
  // No racer can still finish: two full rounds pass and nothing changes (e.g. Dash alone in the lead).
  race.stall = race.sigBefore === positionSig(race) ? (race.stall ?? 0) + 1 : 0;
  if (race.stall >= 2 * live + 2) {
    syslog(s, "No racer can still finish. The race ends here.");
    race.over = true;
  }
}

/** Run automatic resolution until someone owes an input. */
export function advance(s: MatchState) {
  for (let guard = 0; guard < 5000; guard++) {
    if (s.pending) return;
    if (s.phase !== "race" || !s.race) return;
    const race = s.race;
    if (race.over) {
      finishRace(s);
      continue;
    }
    if (s.seg) {
      const kind = s.seg.kind;
      runSegment(s, kind);
      if (kind === "turn") afterTurn(s);
      continue;
    }
    if (!race.setupDone) {
      runSegment(s, "setup");
      continue;
    }
    if (race.turnCount >= MAX_TURNS_PER_RACE) {
      syslog(s, "The race has gone on too long. It ends here.");
      race.over = true;
      continue;
    }
    race.sigBefore = positionSig(race);
    runSegment(s, "turn");
    afterTurn(s);
  }
}

/** Sum each player's points in one race by source, from the log. */
export function pointsBreakdown(s: MatchState, raceIndex: number): PointsBreakdown[] {
  const out: PointsBreakdown[] = s.players.map((_, player) => ({ player, place: 0, stars: 0, powers: [], total: 0 }));
  for (const l of s.log) {
    if (l.race !== raceIndex || !l.points) continue;
    const b = out[l.points.player];
    if (!b) continue;
    b.total += l.points.n;
    if (l.points.source === "star") b.stars += l.points.n;
    else if (l.points.source === "power" && l.points.power) {
      const e = b.powers.find((x) => x.power === l.points!.power);
      if (e) e.n += l.points.n;
      else b.powers.push({ power: l.points.power, n: l.points.n });
    } else b.place += l.points.n;
  }
  return out;
}

function finishRace(s: MatchState) {
  const race = s.race!;
  // "When the race ends" powers (no choices allowed here). Runs once, also for a called-off race.
  if (!race.endHooksDone) {
    race.endHooksDone = true;
    const c = new Ctx(s, []);
    race.current = null;
    try {
      for (const [holder, d] of [...c.powers()]) d.atRaceEnd?.(c, holder);
    } catch (e) {
      syslog(s, `⚠ Engine error: ${(e as Error)?.message ?? e}`);
    }
  }
  const all = Object.values(race.racers);
  const turnRank = (r: RacerState) => race.order.indexOf(r.owner);
  const onTrack = all.filter((r) => r.status === "track").sort((a, b) => b.pos - a.pos || turnRank(a) - turnRank(b));
  const ranking = [
    ...race.finishers.map((id) => race.racers[id]),
    ...onTrack,
    ...race.knockouts
      .slice()
      .reverse()
      .map((id) => race.racers[id]),
  ];
  const result: RaceResult = {
    index: race.index,
    points: pointsBreakdown(s, race.index),
    places: ranking.map((r) => ({
      racer: r.id,
      ...(r.partner ? { partner: r.partner } : {}),
      owner: r.owner,
      place: r.place ?? null,
      out: r.status === "out",
      pos: r.pos,
    })),
    winners: race.finishers.slice(0, 1),
    ...(race.cancelled ? { cancelled: true } : {}),
    farthestBehind: ranking[ranking.length - 1].owner,
  };
  s.results.push(result);
  syslog(s, `Race ${race.index + 1} is over!`);
  race.current = null;
  s.phase = "results";
  s.pending = null;
  s.ready = s.players.map((p) => p.kind === "ai");
  if (s.ready.every(Boolean)) nextAfterResults(s);
}

function nextAfterResults(s: MatchState) {
  if (s.results.length < s.settings.races) {
    startPickPhase(s);
    return;
  }
  s.phase = "done";
  const max = Math.max(...s.scores);
  s.winners = s.players.map((_, i) => i).filter((i) => s.scores[i] === max);
  syslog(s, `Game over! ${s.winners.map((w) => s.players[w].name).join(" & ")} win${s.winners.length > 1 ? " together" : "s"}!`);
}

// ---------- public API ----------

/** Players who currently owe an action. */
export function actingPlayers(s: MatchState): number[] {
  switch (s.phase) {
    case "draft":
      return [s.draft.order[s.draft.pickIdx]];
    case "pick":
      return s.players.map((_, i) => i).filter((i) => !s.picks[i]);
    case "race":
      return s.pending ? [s.pending.player] : [];
    case "results":
      return s.players.map((_, i) => i).filter((i) => !s.ready[i]);
    default:
      return [];
  }
}

export function applyAction(s: MatchState, player: number, action: Action): string | null {
  if (!action || typeof action !== "object" || typeof (action as Action).type !== "string") return "Bad action.";
  if (!Number.isInteger(player) || player < 0 || player >= s.players.length) return "Not a player.";
  switch (action.type) {
    case "draft": {
      if (s.phase !== "draft") return "Not drafting now.";
      if (s.draft.order[s.draft.pickIdx] !== player) return "Not your pick.";
      if (typeof action.racer !== "string" || !draftOptions(s).includes(action.racer)) return "That racer isn't available.";
      s.draft.hands[player].push(action.racer);
      syslog(s, `${s.players[player].name} drafts ${RACERS[action.racer].emoji} ${RACERS[action.racer].name}`);
      s.draft.pickIdx++;
      if (s.draft.pickIdx >= s.draft.order.length) startPickPhase(s);
      return null;
    }
    case "pick": {
      if (s.phase !== "pick") return "Not picking now.";
      if (s.picks[player]) return "You already picked.";
      const want = pickCount(s);
      const ids = action.racers;
      if (!Array.isArray(ids) || ids.length !== want || new Set(ids).size !== want) return want === 1 ? "Pick one racer." : `Pick ${want} different racers.`;
      const opts = pickOptions(s, player);
      if (!ids.every((id) => typeof id === "string" && opts.includes(id))) return "You can't pick that racer.";
      s.picks[player] = ids.slice();
      maybeStartRace(s);
      return null;
    }
    case "answer": {
      if (s.phase !== "race" || !s.pending || !s.seg) return "Nothing to answer.";
      if (s.pending.player !== player) return "Not your choice.";
      if (typeof action.option !== "string" || !s.pending.options.some((o) => o.id === action.option)) return "Not an option.";
      rewindSegment(s, action.option);
      advance(s);
      return null;
    }
    case "ready": {
      if (s.phase !== "results") return "Nothing to continue.";
      s.ready[player] = true;
      if (s.ready.every(Boolean)) nextAfterResults(s);
      return null;
    }
    default:
      return "Unknown action.";
  }
}

/** How many log entries a view carries. Clients only animate new entries. */
export const VIEW_LOG = 160;

export function viewFor(s: MatchState, viewer: number): MatchView {
  const { seg: _seg, rng: _rng, script: _script, picks, log, ...rest } = s;
  const masked = picks.map((p, i) => (s.phase === "pick" && i !== viewer && p ? ("hidden" as const) : p));
  return {
    ...rest,
    log: log.slice(-VIEW_LOG),
    picks: masked,
    you: viewer,
    acting: actingPlayers(s),
  };
}
