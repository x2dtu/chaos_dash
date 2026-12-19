import type { RacerDef } from "../defs";

export const cupid: RacerDef = {
  id: "cupid", name: "Cupid", emoji: "💘", color: "#f06292", strength: 3, stage: 1,
  power: "Pair Up",
  text: "When any racer stops on a space with exactly one other racer, I move 2.",
  onEvent(c, self, ev) {
    if (ev.t === "stopped" && ev.others.length === 1) c.move(self, 2, "power", { holder: self, power: "cupid" });
  },
};
