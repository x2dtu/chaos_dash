import type { RacerDef } from "../defs";

export const rambler: RacerDef = {
  id: "rambler", name: "Rambler", emoji: "🐐", color: "#795548", strength: 3, stage: 1,
  power: "Headbutt",
  text: "When I pass a racer, they move −2.",
  onEvent(c, self, ev) {
    if (ev.t !== "moved" || ev.racer !== self) return;
    for (const o of ev.passed) c.move(o, -2, "power", { holder: self, power: "rambler" });
  },
  rollNotes(c, self, roller) {
    if (roller !== self) return [];
    const me = c.r(self).pos;
    return c.order().some((o) => o !== self && c.r(o).pos > me && c.r(o).pos <= me + 6) ? ["Racers you pass move −2"] : [];
  },
};
