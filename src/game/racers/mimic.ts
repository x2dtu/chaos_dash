import type { RacerDef } from "../defs";

/** The engine handles Mimic: see Ctx.refreshMimics and Ctx.powersOf. */
export const mimic: RacerDef = {
  id: "mimic", name: "Mimic", emoji: "🪞", color: "#90a4ae", strength: 3, stage: 1,
  power: "Copycat Stance",
  text: "I have the power of the racer currently in the lead (I pick if tied). Switches as the lead changes; no power if I'm the only leader.",
};
