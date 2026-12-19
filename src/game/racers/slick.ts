import type { RacerDef } from "../defs";

export const slick: RacerDef = {
  id: "slick", name: "Slick", emoji: "🛢️", color: "#37474f", strength: 2, stage: 1,
  power: "Oil Spill",
  text: "Any racer that passes me trips.",
  onEvent(c, self, ev) {
    if (ev.t === "moved" && ev.racer !== self && ev.passed.includes(self)) c.trip(ev.racer, { holder: self, power: "slick" });
  },
  boardMarks: (c, self) => [{ space: c.r(self).pos, icon: "🛢️", label: `${c.poss(self)} Oil Spill: pass this space's Slick and you trip` }],
};
