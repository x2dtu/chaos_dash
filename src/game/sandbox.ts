// Racer sandbox for tests: place racers, script dice and answers, run a turn, assert positions.
// Stage 2: new powers are quickest to verify here (see scripts/test.ts for examples).

import { DEFAULT_SCORING, runSegment, resumeSegment } from "./match";
import { RACERS } from "./racers";
import { DEFAULT_TRACK } from "./tracks";
import type { MatchState, Pending, RacerId, RacerState } from "./types";

export interface SandboxRacer {
  id: RacerId;
  pos?: number;
  tripped?: boolean;
  extra?: string;
  /** Tag Team: a second racer combined into this one. */
  partner?: RacerId;
}

export type Answerer = (p: Pending) => string | undefined;

/** Default answers: roll, keep, decline optional powers, otherwise the first option. */
export function defaultAnswer(p: Pending): string {
  const ids = p.options.map((o) => o.id);
  if (p.tag === "roll") return ids.includes("roll") ? "roll" : ids[0];
  if (p.tag === "reroll") return "keep";
  for (const no of ["no", "skip", "keep"]) if (ids.includes(no)) return no;
  return ids[0];
}

export class Sandbox {
  /** Track used when none is given. Tests point this at a fixed test track so board edits don't break them. */
  static defaultTrack = DEFAULT_TRACK;
  s: MatchState;
  /** Queue of answers consumed in order; falls back to defaultAnswer. Entries can be functions. */
  answers: (string | Answerer)[] = [];
  asked: Pending[] = [];
  /** Answers by policy, tried after the queue and before defaultAnswer. */
  policy?: Answerer;

  constructor(racers: (RacerId | SandboxRacer)[], opts: { dice?: number[]; raceIndex?: number; results?: MatchState["results"]; trackId?: string } = {}) {
    const list = racers.map((r) => (typeof r === "string" ? { id: r } : r));
    for (const r of list) if (!RACERS[r.id]) throw new Error(`unknown racer ${r.id}`);
    const n = list.length;
    const rs: Record<RacerId, RacerState> = {};
    list.forEach((r, i) => {
      rs[r.id] = { id: r.id, owner: i, pos: r.pos ?? 0, status: "track", tripped: !!r.tripped, extra: r.extra, partner: r.partner, mem: {} };
    });
    this.s = {
      id: "sandbox",
      players: list.map((r) => ({ name: `P${r.id}`, kind: "ai" })),
      settings: { trackId: opts.trackId ?? Sandbox.defaultTrack, races: 2 },
      scoring: DEFAULT_SCORING,
      phase: "race",
      scores: list.map(() => 0),
      draft: {
        revealed: list.flatMap((r) => [r.id, ...(r.partner ? [r.partner] : [])]),
        rolloff: [],
        order: [],
        pickIdx: 0,
        hands: list.map((r) => [r.id, ...(r.partner ? [r.partner] : [])]),
      },
      used: list.map((r) => [r.id, ...(r.partner ? [r.partner] : [])]),
      picks: list.map((r) => [r.id, ...(r.partner ? [r.partner] : [])]),
      race: {
        index: opts.raceIndex ?? 0,
        order: list.map((_, i) => i),
        racers: rs,
        normalIdx: 0,
        extraTurns: [],
        current: null,
        turn: null,
        turnCount: 0,
        setupDone: true,
        started: false,
        finishers: [],
        knockouts: [],
        over: false,
      },
      results: opts.results ?? [],
      ready: list.map(() => false),
      pending: null,
      seg: null,
      log: [],
      rng: 12345,
      script: opts.dice?.slice() ?? [],
      winners: [],
    };
    void n;
  }

  dice(...d: number[]) {
    this.s.script.push(...d);
    return this;
  }
  answer(...a: (string | Answerer)[]) {
    this.answers.push(...a);
    return this;
  }
  /** Whose normal turn comes next (index into the racer list). */
  setNext(id: RacerId) {
    const owner = this.s.race!.racers[id].owner;
    this.s.race!.normalIdx = (owner - 1 + this.s.players.length) % this.s.players.length;
    this.s.race!.normalTok = 99;
    this.s.race!.started = true;
    return this;
  }

  private resolve(kind: "setup" | "turn") {
    runSegment(this.s, kind);
    for (let guard = 0; this.s.pending && guard < 200; guard++) {
      const p = this.s.pending;
      this.asked.push(p);
      let a: string | undefined;
      while (this.answers.length && a === undefined) {
        const next = this.answers.shift()!;
        a = typeof next === "function" ? next(p) : next;
      }
      a ??= this.policy?.(p);
      a ??= defaultAnswer(p);
      if (!p.options.some((o) => o.id === a)) throw new Error(`answer "${a}" not in options for ${p.tag}: ${p.options.map((o) => o.id).join(",")}`);
      resumeSegment(this.s, a);
    }
  }
  /** Run "before my race" powers. */
  setup() {
    this.s.race!.setupDone = false;
    this.resolve("setup");
    return this;
  }
  /** Run one turn (of `who`, if given). */
  turn(who?: RacerId) {
    if (who) this.setNext(who);
    if (!this.s.race!.over) this.resolve("turn");
    return this;
  }
  pos(id: RacerId) {
    return this.s.race!.racers[id].pos;
  }
  r(id: RacerId) {
    return this.s.race!.racers[id];
  }
  score(id: RacerId) {
    return this.s.scores[this.s.race!.racers[id].owner];
  }
  get over() {
    return this.s.race!.over;
  }
  logText() {
    return this.s.log.map((l) => l.text).join("\n");
  }
}
