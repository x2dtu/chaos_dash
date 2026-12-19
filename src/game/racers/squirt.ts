import type { RacerDef } from "../defs";

export const squirt: RacerDef = {
  id: "squirt", name: "Squirt", emoji: "🔫", color: "#29b6f6", strength: 2, stage: 2,
  power: "Soaker",
  text: "At the end of my turn, I roll a die and trip every racer within that many spaces ahead of me.",
  onEvent(c, self, ev) {
    if (ev.t !== "turnEnd" || ev.racer !== self) return;
    const cause = { holder: self, power: "squirt" };
    const n = c.d6(self);
    const me = c.r(self).pos;
    c.log(`🔫 ${c.poss(self)} Soaker: rolls a ${n}`, "die", { dice: [{ racer: self, face: n }], power: cause });
    const hit = c.order().filter((o) => o !== self && c.r(o).pos > me && c.r(o).pos <= me + n);
    for (const o of hit) c.trip(o, cause, `🔫 ${c.poss(self)} Soaker: ${c.name(o)} gets soaked and trips!`);
    if (!hit.length) c.log(`${c.poss(self)} Soaker hits nobody`, "power");
  },
};
