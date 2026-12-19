import type { RacerDef } from "../defs";

export const zapper: RacerDef = {
  id: "zapper", name: "Zapper", emoji: "🪼", color: "#ce93d8", strength: 2, stage: 2,
  power: "Sting",
  text: "Other racers within 1 space of me roll a 1 on every roll.",
  forceDie: (c, self, roller) => (roller && roller !== self && c.onTrack(roller) && Math.abs(c.r(roller).pos - c.r(self).pos) <= 1 ? 1 : null),
  badges(c, self) {
    const me = c.r(self).pos;
    return c
      .order()
      .filter((o) => o !== self && Math.abs(c.r(o).pos - me) <= 1)
      .map((o) => ({ racer: o, icon: "🪼", label: `Within 1 space of ${c.name(self)}: every roll is a 1` }));
  },
};
