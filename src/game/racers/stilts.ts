import type { RacerDef } from "../defs";

export const stilts: RacerDef = {
  id: "stilts", name: "Stilts", emoji: "🦒", color: "#ffb300", strength: 4, stage: 1,
  power: "Long Strides",
  text: "Instead of rolling for my main move, I may move 5.",
  mainMoveAlternatives: () => [{ id: "5", label: "🦒 Move 5 instead of rolling" }],
  doAlternative(c, self) {
    c.log(`${c.poss(self)} Long Strides: main move of 5 instead of rolling`);
    c.used({ holder: self, power: "stilts" }, `stride ${self} ${c.r(self).pos}`);
    c.drain();
    c.mainMoveDistance(self, 5);
  },
};
