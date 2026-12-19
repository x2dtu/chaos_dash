import type { RacerDef } from "../defs";
import { shuffle } from "../rng";
import { OUTSIDE_RACE } from "./registry";

/** Powers that only do something before the race: useless when soaked up mid-race. */
const BEFORE_RACE_ONLY = new Set(["mysterybox", "echo", "standin", "heir", "bestie", "rodeo"]);

export const sponge: RacerDef = {
  id: "sponge", name: "Sponge", emoji: "🧽", color: "#fdd835", strength: 3, stage: 2,
  power: "Soak It Up",
  text: "If I roll a 1 or 2 for my main move, I gain a random unused racer's power for the rest of the race, before moving. Powers keep stacking.",
  onEvent(c, self, ev) {
    if (ev.t !== "faceFinal" || ev.racer !== self || ev.face > 2) return;
    const have = c.ownPowers(self);
    const deck = c.unusedDeck().filter((id) => id !== "sponge" && !BEFORE_RACE_ONLY.has(id) && !OUTSIDE_RACE.has(id) && !have.includes(id));
    const pick = shuffle(c.s, deck)[0];
    if (!pick) return;
    c.gain(self, pick, { holder: self, power: "sponge" });
  },
  rollNotes: (_c, self, roller) => (roller === self ? ["1 or 2: soak up a random power first"] : []),
};
