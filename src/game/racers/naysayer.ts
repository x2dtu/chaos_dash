import type { RacerDef } from "../defs";

export const naysayer: RacerDef = {
  id: "naysayer", name: "Naysayer", emoji: "📣", color: "#8d6e63", strength: 1, stage: 2,
  power: "Boo!",
  text: "Once per turn, I can make a racer ahead of me reroll its main move.",
  forceReroll(c, self, roller, face) {
    if (c.r(roller).pos <= c.r(self).pos) return false;
    if (!c.yesNo(self, "naysayer", `Boo!: make ${c.name(roller)} reroll their ${face}?`, "Boo! Reroll", "Let it go")) return false;
    c.log(`📣 ${c.poss(self)} Boo!: ${c.name(roller)} has to reroll the ${face}`);
    c.used({ holder: self, power: "naysayer" }, `boo ${roller}`);
    return true;
  },
  rollNotes: (c, self, roller) => (roller !== self && c.r(roller).pos > c.r(self).pos ? [`${c.name(self)} may make you reroll once`] : []),
};
