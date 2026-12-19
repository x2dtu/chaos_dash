import type { RacerDef } from "../defs";

export const uphill: RacerDef = {
  id: "uphill", name: "Uphill", emoji: "🧗", color: "#00897b", strength: 3, stage: 1,
  power: "Keep Pushing",
  text: "Before my race, I gain 4 points. If I roll a 6 for my main move, I don't move; I warp to Start and lose 1 point.",
  beforeRace(c, self) {
    c.addPoints(c.r(self).owner, 4, `${c.poss(self)} Keep Pushing`, { holder: self, power: "uphill" }, "power");
  },
  riskyAlone: () => true,
  onEvent(c, self, ev) {
    if (ev.t !== "faceFinal" || ev.racer !== self || ev.face !== 6 || !c.race.turn) return;
    const cause = { holder: self, power: "uphill" };
    c.race.turn.mainCancelled = true;
    c.log(`${c.name(self)} rolled a 6 and slides all the way back down!`);
    c.warp(self, 0, cause);
    c.addPoints(c.r(self).owner, -1, `${c.poss(self)} Keep Pushing`, cause, "power");
  },
  rollNotes: (_c, self, roller) => (roller === self ? ["6: you don't move, you slide back to Start and lose 1 point"] : []),
};
