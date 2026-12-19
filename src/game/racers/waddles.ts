import type { RacerDef } from "../defs";

export const waddles: RacerDef = {
  id: "waddles", name: "Waddles", emoji: "🐧", color: "#263238", strength: 5, stage: 2,
  power: "Belly Slide",
  text: "When a racer passes me, I trip. While tripped, I don't skip my main move: I roll it doubled, then stand up.",
  onEvent(c, self, ev) {
    if (ev.t === "moved" && ev.racer !== self && ev.passed.includes(self)) c.trip(self, { holder: self, power: "waddles" }, `🐧 ${c.name(self)} gets bowled over by ${c.name(ev.racer)} and trips!`);
  },
  rollsWhileTripped: () => true,
};
