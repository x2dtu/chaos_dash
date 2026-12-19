import type { RacerDef } from "../defs";

export const swirl: RacerDef = {
  id: "swirl", name: "Swirl", emoji: "🌀", color: "#7e57c2", strength: 3, stage: 1,
  power: "Look Into My Eyes",
  text: "Before my main move, I may warp any racer to my space.",
  beforeMainMove(c, self, current) {
    if (self !== current) return;
    const me = c.r(self).pos;
    const targets = c.order().filter((o) => o !== self && c.r(o).pos !== me);
    const t = c.chooseRacer(self, "swirl", "Look Into My Eyes: warp a racer to your space?", targets, "Don't");
    if (t) c.warp(t, me, { holder: self, power: "swirl" });
  },
};
