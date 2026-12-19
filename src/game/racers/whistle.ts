import type { RacerDef } from "../defs";

export const whistle: RacerDef = {
  id: "whistle", name: "Captain Whistle", emoji: "🧢", color: "#1e88e5", strength: 2, stage: 1,
  power: "Huddle Up",
  text: "Every racer on my space, including me, gets +1 to their main move.",
  mainMoveModifier(c, self, roller) {
    return c.r(roller).pos === c.r(self).pos ? 1 : 0;
  },
  boardMarks: (c, self) => [{ space: c.r(self).pos, icon: "🧢", label: `${c.poss(self)} Huddle Up: +1 to main moves made from here` }],
};
