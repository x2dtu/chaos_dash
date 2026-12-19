import type { RacerDef } from "../defs";

export const zoomer: RacerDef = {
  id: "zoomer", name: "Zoomer", emoji: "💨", color: "#80deea", strength: 5, stage: 2,
  power: "Drive-By",
  text: "When my main move passes at least one racer, I get 1 point.",
  onEvent(c, self, ev) {
    if (ev.t !== "moved" || ev.racer !== self || ev.kind !== "main" || !ev.passed.length) return;
    c.addPoints(c.r(self).owner, 1, `${c.poss(self)} Drive-By`, { holder: self, power: "zoomer" }, "power");
  },
};
