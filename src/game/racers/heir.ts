import type { RacerDef } from "../defs";

export const heir: RacerDef = {
  id: "heir", name: "Heir", emoji: "🍼", color: "#f8bbd0", strength: 3, stage: 2,
  power: "Head Start",
  text: "I start the race on Corner 1.",
  beforeRace(c, self) {
    const corner = c.track.corners[0];
    const rs = c.r(self);
    if (corner === undefined || rs.pos >= corner) return;
    // Placement, not a move or a stop: nothing triggers.
    rs.pos = corner;
    c.log(`🍼 ${c.poss(self)} Head Start: ${c.name(self)} starts on Corner 1 (space ${corner})`, "power", { power: { holder: self, power: "heir" } });
  },
};
