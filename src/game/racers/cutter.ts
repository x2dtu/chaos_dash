import type { RacerDef } from "../defs";

export const cutter: RacerDef = {
  id: "cutter", name: "Cutter", emoji: "✂️", color: "#00838f", strength: 3, stage: 1,
  power: "Line Jump",
  text: "When any racer rolls a 1 for their main move, I take the next turn.",
  onEvent(c, self, ev) {
    if (ev.t === "faceFinal" && ev.face === 1)
      c.extraTurn(self, { holder: self, power: "cutter" }, `✂️ ${c.poss(self)} Line Jump: ${c.name(self)} takes the next turn`);
  },
  rollNotes: (c, self, roller) => [roller === self ? "1: you take another turn" : `1: ${c.name(self)} takes the next turn`],
};
