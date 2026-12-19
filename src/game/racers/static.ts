import type { RacerDef } from "../defs";

/** The engine handles the "no powers" part: see Ctx.suppressed and Ctx.powersOf. */
export const staticRacer: RacerDef = {
  id: "static", name: "Static", emoji: "📺", color: "#757575", strength: 1, stage: 2,
  power: "Dead Zone",
  text: "Racers ahead of me have no powers and −1 to their main move.",
  mainMoveModifier: (c, self, roller) => (roller !== self && c.r(roller).pos > c.r(self).pos ? -1 : 0),
  badges(c, self) {
    const me = c.r(self).pos;
    return c
      .order()
      .filter((o) => o !== self && c.r(o).pos > me)
      .map((o) => ({ racer: o, icon: "📺", label: `Ahead of ${c.name(self)}: no powers and −1 to its main move` }));
  },
};
