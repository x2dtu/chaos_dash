import type { RacerDef } from "../defs";
import { OUTSIDE_RACE, RACERS } from "./registry";
import { shuffle } from "../rng";

export const mysterybox: RacerDef = {
  id: "mysterybox", name: "Mystery Box", emoji: "🎁", color: "#f9a825", strength: 3, stage: 1,
  power: "Surprise Inside",
  text: "Before my race, draw 3 racers from the unused deck and pick one. I have its power for this race.",
  beforeRace(c, self) {
    const pool = shuffle(c.s, c.unusedDeck().filter((id) => id !== "mysterybox" && !OUTSIDE_RACE.has(id))).slice(0, 3);
    if (!pool.length) return;
    c.log(`${c.name(self)} opens the box: ${pool.map((id) => RACERS[id].name).join(", ")}`, "power", {
      power: { holder: self, power: "mysterybox" },
    });
    const pick = c.ask(c.r(self).owner, {
      racer: self,
      tag: "mysterybox",
      prompt: "Surprise Inside: pick a power for this race",
      options: pool.map((id) => ({ id, label: `${RACERS[id].emoji} ${RACERS[id].name}: ${RACERS[id].power}. ${RACERS[id].text}` })),
    });
    c.adopt(self, pick);
  },
};
