import type { RacerDef } from "../defs";

export const boulder: RacerDef = {
  id: "boulder", name: "Boulder", emoji: "⛰️", color: "#6d4c41", strength: 2, stage: 1,
  power: "Big Presence",
  text: "No one else can be on my space (except Start). A racer that would end up there is put on the space just behind me instead.",
  redirectArrival(c, self, _mover, space) {
    const me = c.r(self).pos;
    return space === me && me > 0 ? me - 1 : null;
  },
  onEvent(c, self, ev) {
    if (ev.t !== "stopped" || ev.racer !== self || ev.space <= 0) return;
    for (const o of c.at(ev.space, self))
      c.warp(o, ev.space - 1, { holder: self, power: "boulder" }, `${c.poss(self)} Big Presence: ${c.name(o)} is shoved back to space ${ev.space - 1}`);
  },
  boardMarks(c, self) {
    const p = c.r(self).pos;
    return p > 0 ? [{ space: p, icon: "⛰️", label: `${c.poss(self)} Big Presence: no one else can be here; arrivals are put on the space behind` }] : [];
  },
};
