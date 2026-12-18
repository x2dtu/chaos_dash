// Look-ahead AI for in-race choices. For each option it plays the rest of the current turn out many times
// on a copy of the game, then picks the option whose outcomes are best for the deciding player.
//
// Fairness: the copy's dice are reseeded right after the choice, so the AI never sees the real upcoming
// rolls. Everything else it uses (positions, powers, scores) is public. Opponents' choices inside the
// play-outs use the simple heuristic AI.

import { answerPending } from "./ai";
import { runSegment, viewFor } from "./match";
import { getTrack } from "./tracks";
import type { MatchState, Pending, Segment } from "./types";

/** Choices worth simulating. Long-term picks (Mystery Box, Echo, Oracle) and number guesses use the heuristic. */
const SMART_TAGS = new Set(["roll", "reroll", "brewster", "boomer", "pep", "clash", "tagalong", "swirl", "crasher", "mimic", "prima", "banana", "pounce", "mayhem3", "naysayer", "inky", "daredevil", "trader", "dicey"]);

/** A main move skipped (being tripped) or gained (extra turn) is worth about one average roll. */
const MOVE_VALUE = 3.5;
/** Prefer the heuristic's answer unless another option is clearly better (keeps noise from flipping choices). */
const MARGIN = 0.1;

/**
 * How good a state is for `player`: their points and track progress minus their opponents'
 * (half the average opponent, half the strongest one). Progress is converted to points.
 */
export function evaluate(s: MatchState, player: number): number {
  const race = s.race;
  const val = s.players.map((_, p) => s.scores[p]);
  if (race && !race.over) {
    const L = getTrack(s.settings.trackId).length;
    const first = s.scoring.places[race.index]?.[0] ?? 4;
    // About 1st-place points spread over the track (a space is worth ~0.33 pts in race 1, ~0.5 in race 2).
    const perSpace = first / 12;
    for (const r of Object.values(race.racers)) {
      let progress: number;
      if (r.status === "out") progress = -4;
      else if (r.status === "finished") progress = L;
      else {
        progress = r.pos;
        if (r.tripped) progress -= MOVE_VALUE;
        progress += MOVE_VALUE * race.extraTurns.filter((x) => x === r.id).length;
      }
      val[r.owner] += perSpace * progress;
    }
  }
  const others = val.filter((_, p) => p !== player);
  if (!others.length) return val[player];
  const mean = others.reduce((a, b) => a + b, 0) / others.length;
  return val[player] - (0.5 * mean + 0.5 * Math.max(...others));
}

/** Play the current turn out with `option` chosen, using fresh dice from `seed`; return the outcome's value. */
function playout(s0: MatchState, option: string, player: number, seed: number): number {
  const seg0 = s0.seg!;
  const at = seg0.answers.length;
  const s: MatchState = JSON.parse(seg0.snap);
  s.seg = { ...seg0, answers: [...seg0.answers, option] };
  s.log = [];
  s.pending = null;
  runSegment(s, seg0.kind, { at, rng: seed });
  // Later choices in the same turn (anyone's) use the quick heuristic.
  for (let guard = 0; guard < 30; guard++) {
    const pend = s.pending as Pending | null; // runSegment sets it
    if (!pend) break;
    const a = answerPending(viewFor(s, pend.player));
    const seg: Segment = s.seg!;
    Object.assign(s, JSON.parse(seg.snap));
    seg.answers.push(a);
    s.seg = seg;
    s.log = [];
    s.pending = null;
    runSegment(s, seg.kind, { at, rng: seed });
  }
  return evaluate(s, player);
}

export interface SmartChoice {
  option: string;
  /** Average outcome per option (for tests and debugging). */
  values: Record<string, number>;
  heuristic: string;
}

/** Pick an answer for `player`'s pending choice by looking ahead, or null if this choice isn't simulated. */
export function smartChoice(s: MatchState, player: number, rollouts?: number): SmartChoice | null {
  const p = s.pending;
  if (s.phase !== "race" || !p || p.player !== player || !s.seg || !SMART_TAGS.has(p.tag) || p.options.length < 2) return null;
  const heuristic = answerPending(viewFor(s, player));
  const n = rollouts ?? Math.max(8, Math.min(24, Math.floor(120 / p.options.length)));
  // The same fresh dice for every option, so options are compared on equal luck.
  const seeds = Array.from({ length: n }, () => Math.floor(Math.random() * 2 ** 32) >>> 0);
  const values: Record<string, number> = {};
  for (const o of p.options) {
    let sum = 0;
    for (const seed of seeds) sum += playout(s, o.id, player, seed);
    values[o.id] = sum / n;
  }
  let best = heuristic;
  for (const o of p.options) if (values[o.id] > (values[best] ?? -Infinity)) best = o.id;
  const option = values[best] - (values[heuristic] ?? -Infinity) > MARGIN ? best : heuristic;
  return { option, values, heuristic };
}

export function smartAnswer(s: MatchState, player: number): string | null {
  return smartChoice(s, player)?.option ?? null;
}

