import type { RacerDef } from "../defs";

export const sludge: RacerDef = {
  id: "sludge", name: "Sludge", emoji: "🍯", color: "#a1887f", strength: 3, stage: 1,
  power: "Sticky Floor",
  text: "Other racers get −1 to their main move.",
  mainMoveModifier: (_c, self, roller) => (roller !== self ? -1 : 0),
};
