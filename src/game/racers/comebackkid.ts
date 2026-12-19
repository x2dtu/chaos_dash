import type { RacerDef } from "../defs";

/** Handled by the match (startRace): an extra token for its player in every race after its first. */
export const comebackkid: RacerDef = {
  id: "comebackkid", name: "Comeback Kid", emoji: "🔁", color: "#0097a7", strength: 4, stage: 2,
  power: "Back Again",
  text: "After my first race, I also race for my player in every later race, as an extra racer.",
};
