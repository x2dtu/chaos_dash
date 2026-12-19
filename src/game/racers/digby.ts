import type { RacerDef } from "../defs";

export const digby: RacerDef = {
  id: "digby", name: "Digby", emoji: "⛏️", color: "#5d4037", strength: 2, stage: 2,
  power: "Tunnel Run",
  text: "If no racer is within 1 space of me, I can skip rolling and move 6 instead. This is still my main move.",
  mainMoveAlternatives(c, self) {
    const me = c.r(self).pos;
    const near = c.order().some((o) => o !== self && Math.abs(c.r(o).pos - me) <= 1);
    return near ? [] : [{ id: "6", label: "⛏️ Tunnel: move 6 instead of rolling" }];
  },
  doAlternative(c, self) {
    c.log(`${c.poss(self)} Tunnel Run: main move of 6 instead of rolling`);
    c.used({ holder: self, power: "digby" }, `tunnel ${self} ${c.r(self).pos}`);
    c.drain();
    c.mainMoveDistance(self, 6);
  },
};
