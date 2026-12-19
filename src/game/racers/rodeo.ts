import type { RacerDef } from "../defs";

/** The engine handles the Boar piece: see Ctx.takeBoars / ridesBoar and RaceState.boars. */
export const rodeo: RacerDef = {
  id: "rodeo", name: "Rodeo", emoji: "🤠", color: "#a1662f", strength: 2, stage: 2,
  power: "Saddle Up",
  text: "I start the race riding the Boar 🐗 (+2 to its rider's main move). A racer that stops on the Boar's space takes it.",
  beforeRace(c, self) {
    (c.race.boars ??= []).push({ holder: self, rider: self, pos: c.r(self).pos });
    c.log(`🐗 ${c.name(self)} saddles up on the Boar`, "power", { power: { holder: self, power: "rodeo" } });
  },
};
