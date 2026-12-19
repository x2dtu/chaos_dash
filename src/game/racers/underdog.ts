import type { RacerDef } from "../defs";

export const underdog: RacerDef = {
  id: "underdog", name: "Underdog", emoji: "🐶", color: "#8d6e63", strength: 2, stage: 1,
  power: "Never Give Up",
  text: "Before my main move, if I'm alone in last place, I gain 1 point.",
  beforeMainMove(c, self, current) {
    if (self !== current || c.order().length < 2) return;
    const last = c.lastPlace();
    if (last.length === 1 && last[0] === self)
      c.addPoints(c.r(self).owner, 1, `${c.poss(self)} Never Give Up`, { holder: self, power: "underdog" }, "power");
  },
  badges(c, self) {
    const last = c.lastPlace();
    return c.order().length > 1 && last.length === 1 && last[0] === self
      ? [{ racer: self, icon: "🐶+1", label: "Alone in last: gains 1 point before the next main move" }]
      : [];
  },
};
