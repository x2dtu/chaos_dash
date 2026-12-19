import type { RacerDef } from "../defs";

/** Enforced in Ctx.move via blocksOvershoot. */
export const referee: RacerDef = {
  id: "referee", name: "Referee", emoji: "🦓", color: "#212121", strength: 2, stage: 1,
  power: "By the Book",
  text: "Other racers can only finish by moving the exact number of spaces needed. If they would overshoot, they don't move.",
  blocksOvershoot: (_c, self, mover) => mover !== self,
  rollNotes(c, self, roller) {
    if (roller === self) return [];
    const need = c.track.length - c.r(roller).pos;
    return need <= 12 ? [`${c.poss(self)} By the Book: you finish only by moving exactly ${need}`] : [];
  },
};
