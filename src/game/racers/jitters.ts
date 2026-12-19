import type { RacerDef } from "../defs";

export const jitters: RacerDef = {
  id: "jitters", name: "Jitters", emoji: "☕", color: "#6a1b9a", strength: 4, stage: 1,
  power: "Can't Sit Still",
  text: "When another racer's power takes effect, I move 1.",
  onEvent(c, self, ev) {
    if (ev.t === "powerUsed" && ev.holder !== self && ev.power !== "jitters")
      c.move(self, 1, "power", { holder: self, power: "jitters" });
  },
};
