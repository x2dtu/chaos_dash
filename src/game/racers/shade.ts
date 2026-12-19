import type { RacerDef } from "../defs";
import { OUTSIDE_RACE } from "./registry";

export const shade: RacerDef = {
  id: "shade", name: "Shade", emoji: "👤", color: "#424242", strength: 3, stage: 2,
  power: "Stolen Glory",
  text: "The first racer to finish 1st is knocked out instead, and I take its power. If that's me, I'm knocked out. After that, anyone can win, me included.",
  // Reaching the line while 1st is open and the power is unused knocks Shade out.
  riskyAlone: (c, self) => !c.mem(self, "shade") && c.race.finishers.length === 0,
  interceptFinish(c, self, racer) {
    const cause = { holder: self, power: "shade" };
    // Once used, the power is spent: 1st place is open to anyone, Shade included.
    if (c.mem(self, "shade")) return false;
    if (racer === self) {
      c.knockOut(self, cause, `👤 ${c.name(self)} reaches the line first and fades away! Knocked out`);
      return true;
    }
    c.setMem(self, "shade", racer);
    const stolen = c.lentPowers(racer).filter((p) => !OUTSIDE_RACE.has(p) && !c.ownPowers(self).includes(p));
    c.knockOut(racer, cause, `👤 ${c.poss(self)} Stolen Glory: ${c.name(racer)} is about to win, but is knocked out instead!`);
    for (const p of stolen) c.gain(self, p, cause);
    return true;
  },
  badges: (c, self) => (c.mem(self, "shade") ? [] : [{ racer: self, icon: "👤", label: "The next racer to finish 1st is knocked out instead, Shade included. Once used, anyone can win." }]),
};
