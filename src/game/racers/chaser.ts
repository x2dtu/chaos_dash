import type { RacerDef } from "../defs";

export const chaser: RacerDef = {
  id: "chaser", name: "Chaser", emoji: "🏎️", color: "#0d47a1", strength: 3, stage: 2,
  power: "Slipstream",
  text: "+1 to my main move for each racer ahead of me still on the track.",
  mainMoveModifier(c, self, roller) {
    if (self !== roller) return 0;
    const me = c.r(self).pos;
    return c.order().filter((o) => o !== self && c.r(o).pos > me).length;
  },
};
