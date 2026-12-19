import type { RacerDef } from "../defs";

export const rocket: RacerDef = {
  id: "rocket", name: "Rocket", emoji: "🚀", color: "#e64a19", strength: 1, stage: 2,
  power: "Afterburner",
  text: "+3 to my main move. If I roll a 6 for my main move, I blow up and I'm knocked out.",
  mainMoveModifier: (_c, self, roller) => (self === roller ? 3 : 0),
  riskyAlone: () => true,
  onEvent(c, self, ev) {
    if (ev.t !== "faceFinal" || ev.racer !== self || ev.face !== 6) return;
    c.knockOut(self, { holder: self, power: "rocket" }, `💥 ${c.name(self)} rolled a 6 and blows up! Knocked out`);
  },
  rollNotes: (_c, self, roller) => (roller === self ? ["6: you blow up and are knocked out"] : []),
};
