import type { RacerDef } from "../defs";

export const innkeeper: RacerDef = {
  id: "innkeeper", name: "Innkeeper", emoji: "🏨", color: "#6a1b9a", strength: 4, stage: 2,
  power: "Room Rate",
  text: "When a racer stops on my space, its player pays me 1 point. If they have none, that racer trips.",
  onEvent(c, self, ev) {
    if (ev.t !== "stopped" || ev.racer === self || ev.space !== c.r(self).pos || !c.onTrack(ev.racer)) return;
    const payer = c.r(ev.racer).owner;
    const me = c.r(self).owner;
    if (payer === me) return;
    const cause = { holder: self, power: "innkeeper" };
    if (!c.payPoint(payer, me, `🏨 ${c.poss(self)} Room Rate: ${c.name(ev.racer)} pays for the room`, cause))
      c.trip(ev.racer, cause, `🏨 ${c.poss(self)} Room Rate: ${c.name(ev.racer)} can't pay and trips!`);
  },
  boardMarks: (c, self) => [{ space: c.r(self).pos, icon: "🏨", label: `${c.poss(self)} Room Rate: stop here and pay 1 point (or trip)` }],
};
