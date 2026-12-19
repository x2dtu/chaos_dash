import type { RacerDef } from "../defs";

export const zeppo: RacerDef = {
  id: "zeppo", name: "Zeppo", emoji: "🎈", color: "#e53935", strength: 4, stage: 1,
  power: "Tailwind",
  text: "If I start my turn before Corner 2, +3 to my main move. On or after Corner 2, −1.",
  mainMoveModifier(c, self, roller) {
    if (roller !== self) return 0;
    const corners = c.track.corners;
    const corner2 = corners[1] ?? corners[0] ?? Math.floor(c.track.length / 2);
    const start = c.race.turn?.racer === self ? c.race.turn.startPos : c.r(self).pos;
    return start < corner2 ? 3 : -1;
  },
  badges(c, self) {
    const corners = c.track.corners;
    const corner2 = corners[1] ?? corners[0] ?? Math.floor(c.track.length / 2);
    const before = c.r(self).pos < corner2;
    return [{ racer: self, icon: before ? "🎈+3" : "🎈−1", label: before ? "Before Corner 2: +3 to the next main move" : "Past Corner 2: −1 to the next main move" }];
  },
};
