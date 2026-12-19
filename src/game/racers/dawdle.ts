import type { RacerDef } from "../defs";

export const dawdle: RacerDef = {
  id: "dawdle", name: "Dawdle", emoji: "🦥", color: "#a1887f", strength: 1, stage: 2,
  power: "No Rush",
  text: "−1 to my main move. When the race ends, I get 3 points if I'm not past Corner 2.",
  mainMoveModifier: (_c, self, roller) => (self === roller ? -1 : 0),
  atRaceEnd(c, self) {
    const corner = c.track.corners[1] ?? c.track.length;
    if (c.r(self).pos <= corner) c.addPoints(c.r(self).owner, 3, `🦥 ${c.poss(self)} No Rush: still not past Corner 2`, { holder: self, power: "dawdle" }, "power");
  },
  badges(c, self) {
    const corner = c.track.corners[1] ?? c.track.length;
    return c.r(self).pos <= corner ? [{ racer: self, icon: "🦥+3", label: "Not past Corner 2: 3 points if the race ends now" }] : [];
  },
};
