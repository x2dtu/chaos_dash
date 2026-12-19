import type { RacerDef } from "../defs";

export const razz: RacerDef = {
  id: "razz", name: "Razz", emoji: "🤡", color: "#ec407a", strength: 3, stage: 1,
  power: "Ha-Ha!",
  text: "When a racer ends their turn within 1 space of where they started it, I move 2.",
  onEvent(c, self, ev) {
    if (ev.t === "turnEnd" && Math.abs(ev.endPos - ev.startPos) <= 1)
      c.move(self, 2, "power", { holder: self, power: "razz" }, `${c.poss(self)} Ha-Ha!: ${c.name(ev.racer)} barely moved, so ${c.name(self)} moves +2`);
  },
};
