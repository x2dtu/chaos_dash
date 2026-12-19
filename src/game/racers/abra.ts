import type { RacerDef } from "../defs";

export const abra: RacerDef = {
  id: "abra", name: "Abra", emoji: "🎩", color: "#3949ab", strength: 3, stage: 1,
  power: "Do-Over",
  text: "I may reroll my main move up to two times.",
  rerollGrants: (_c, self, roller) => (roller === self ? 2 : 0),
  rollNotes: (_c, self, roller) => (roller === self ? ["Up to 2 rerolls"] : []),
};
