// On-screen hints derived from public state: board marks, token badges and pre-roll notes.
// Each racer module can contribute via its boardMarks / badges / rollNotes hooks (see defs.ts).

import type { Hint } from "./defs";
import { Ctx } from "./race";
import { getTrack } from "./tracks";
import type { MatchState, MatchView, RaceState, RacerId } from "./types";

export interface Hints {
  marks: Record<number, Hint[]>;
  badges: Record<RacerId, Hint[]>;
  /** Notes for the racer about to roll (empty unless a roll or reroll prompt is up). */
  rollNotes: string[];
  roller: RacerId | null;
}

/** `positions`/`tripped` override live positions while the client is still animating. */
export function computeHints(v: MatchView, positions?: Record<RacerId, number | null>, tripped?: RacerId[]): Hints {
  const out: Hints = { marks: {}, badges: {}, rollNotes: [], roller: null };
  if (!v.race) return out;
  const race: RaceState = structuredClone(v.race);
  const L = getTrack(v.settings.trackId).length;
  if (positions) {
    for (const r of Object.values(race.racers)) {
      const p = positions[r.id];
      if (p === null || p === undefined) r.status = "out";
      else {
        r.pos = p;
        r.status = p >= L ? "finished" : "track";
      }
      if (tripped) r.tripped = tripped.includes(r.id);
    }
  }
  const s = { ...v, race, seg: null, rng: 0, script: [] } as unknown as MatchState;
  const c = new Ctx(s, []);

  const safe = <T>(fn: () => T, fallback: T): T => {
    try {
      return fn();
    } catch {
      return fallback; // a hint must never break the board
    }
  };
  // Boars (Rodeo) are pieces, not powers: shown whatever happens to their owner's powers.
  for (const b of race.boars ?? []) {
    if (b.rider && c.onTrack(b.rider)) (out.badges[b.rider] ??= []).push({ icon: "🐗", label: "Riding the Boar: +2 to its main move. Stop on its space to take it" });
    else if (!b.rider) (out.marks[b.pos] ??= []).push({ icon: "🐗", label: "The Boar: stop here to ride it (+2 to your main move)" });
  }
  for (const [holder, d] of c.powers()) {
    for (const m of safe(() => d.boardMarks?.(c, holder) ?? [], [])) (out.marks[m.space] ??= []).push({ icon: m.icon, label: m.label });
    for (const b of safe(() => d.badges?.(c, holder) ?? [], [])) (out.badges[b.racer] ??= []).push({ icon: b.icon, label: b.label });
  }

  const p = v.pending;
  if (p && (p.tag === "roll" || p.tag === "reroll") && p.racer && c.onTrack(p.racer)) {
    const roller = p.racer;
    out.roller = roller;
    const mods: string[] = [];
    for (const [holder, d] of c.powers()) {
      const m = safe(() => d.mainMoveModifier?.(c, holder, roller) ?? 0, 0);
      if (m) mods.push(`${m > 0 ? "+" : "−"}${Math.abs(m)} ${d.power}${holder !== roller ? ` (${c.name(holder)})` : ""}`);
    }
    if (mods.length) out.rollNotes.push(`Main move: ${mods.join(", ")}`);
    for (const [holder, d] of c.powers()) out.rollNotes.push(...safe(() => d.rollNotes?.(c, holder, roller) ?? [], []));
  }
  return out;
}

