import type { RacerDef } from "../defs";

export const chomper: RacerDef = {
  id: "chomper", name: "Chomper", emoji: "🦈", color: "#546e7a", strength: 3, stage: 1,
  power: "Gulp",
  text: "When I stop on a space with exactly one other racer, that racer is knocked out of the race.",
  onEvent(c, self, ev) {
    if (ev.t !== "stopped" || ev.racer !== self || ev.others.length !== 1) return;
    const o = ev.others[0];
    if (c.onTrack(o) && c.r(o).pos === ev.space) c.knockOut(o, { holder: self, power: "chomper" }, `🦈 ${c.poss(self)} Gulp: ${c.name(o)} is knocked out!`);
  },
  badges(c, self) {
    const me = c.r(self).pos;
    return c
      .order()
      .filter((o) => o !== self && c.r(o).pos - me >= 1 && c.r(o).pos - me <= 6 && c.at(c.r(o).pos).length === 1)
      .map((o) => ({ racer: o, icon: "🦈", label: `Alone within ${c.poss(self)} reach: if ${c.name(self)} stops here, this racer is knocked out` }));
  },
  rollNotes(c, self, roller) {
    if (roller !== self) return [];
    const me = c.r(self).pos;
    const targets = c.order().filter((o) => o !== self && c.r(o).pos - me >= 1 && c.r(o).pos - me <= 6 && c.at(c.r(o).pos).length === 1);
    return targets.length ? [`Gulp targets: ${targets.map((o) => `${c.name(o)} (${c.r(o).pos - me} ahead)`).join(", ")}`] : [];
  },
};
