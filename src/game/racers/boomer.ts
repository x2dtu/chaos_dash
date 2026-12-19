import type { RacerDef } from "../defs";

export const boomer: RacerDef = {
  id: "boomer", name: "Boomer", emoji: "💥", color: "#ff5722", strength: 3, stage: 1,
  power: "Overclock",
  text: "After rolling my main move, I may double it. If I do, I trip.",
  ownDistance(c, self, dist) {
    if (dist <= 0) return dist;
    if (!c.yesNo(self, "boomer", `Overclock: double your ${dist} to ${dist * 2}? You'll trip.`, `Double to ${dist * 2}`, `Keep ${dist}`)) return dist;
    const cause = { holder: self, power: "boomer" };
    c.log(`💥 ${c.poss(self)} Overclock: ${dist} doubles to ${dist * 2}`);
    c.used(cause, `double ${self}`);
    c.trip(self, cause);
    return dist * 2;
  },
  rollNotes: (_c, self, roller) => (roller === self ? ["After rolling you may double it (and trip)"] : []),
};
