import type { RacerDef } from "../defs";

export const soreloser: RacerDef = {
  id: "soreloser", name: "Sore Loser", emoji: "😭", color: "#5c6bc0", strength: 4, stage: 2,
  power: "Not Fair!",
  text: "If every other racer is 5+ spaces ahead of me at the start of my turn, the race is called off and I get 3 points. Nobody else gets 1st or 2nd.",
  turnStart(c, self, current) {
    if (self !== current) return;
    const me = c.r(self).pos;
    const others = c.order().filter((o) => o !== self);
    if (!others.length || !others.every((o) => c.r(o).pos >= me + 5)) return;
    const cause = { holder: self, power: "soreloser" };
    c.addPoints(c.r(self).owner, 3, `😭 ${c.poss(self)} Not Fair!`, cause, "power");
    c.cancelRace(`😭 ${c.name(self)} throws a tantrum: the race is called off! No more places are awarded.`, cause);
  },
  badges(c, self) {
    const me = c.r(self).pos;
    const others = c.order().filter((o) => o !== self);
    return others.length && others.every((o) => c.r(o).pos >= me + 5)
      ? [{ racer: self, icon: "😭⚠", label: "Everyone is 5+ ahead: the race is called off at the start of its turn" }]
      : [];
  },
};
