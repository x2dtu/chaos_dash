import type { RacerDef } from "../defs";

export const banana: RacerDef = {
  id: "banana", name: "Banana", emoji: "🍌", color: "#fbc02d", strength: 3, stage: 2,
  power: "Slip 'Em",
  text: "At the start of my turn, I can trip the leader.",
  turnStart(c, self, current) {
    if (self !== current) return;
    const targets = c.leaders().filter((o) => o !== self && !c.r(o).tripped);
    if (!targets.length) return;
    const t = c.chooseRacer(self, "banana", "Slip 'Em: trip the leader?", targets, "Don't");
    if (t) c.trip(t, { holder: self, power: "banana" });
  },
};
