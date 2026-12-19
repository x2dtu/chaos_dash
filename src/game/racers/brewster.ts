import type { RacerDef } from "../defs";

export const brewster: RacerDef = {
  id: "brewster", name: "Brewster", emoji: "🧪", color: "#8e44ad", strength: 3, stage: 1,
  power: "Lucky Brew",
  text: "If my main move roll is a 1 or 2, I may move 4 instead.",
  adjustFace(c, self, face) {
    if (face > 2) return face;
    if (!c.yesNo(self, "brewster", `Lucky Brew: you rolled a ${face}. Make it a 4?`, "Make it a 4", `Keep the ${face}`)) return face;
    c.log(`${c.poss(self)} Lucky Brew: the ${face} becomes a 4`);
    c.used({ holder: self, power: "brewster" }, `face ${self}`);
    return 4;
  },
  rollNotes: (_c, self, roller) => (roller === self ? ["1 or 2: you may make it a 4"] : []),
};
