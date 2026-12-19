import type { RacerDef } from "../defs";
import { rollD6 } from "../rng";

export const grumps: RacerDef = {
  id: "grumps", name: "Grumps", emoji: "😒", color: "#78909c", strength: 4, stage: 2,
  power: "No Sixes",
  text: "Any 6 rolled by anyone, for anything, is rerolled, and I move 1 each time.",
  afterDie(c, self, roller, face) {
    const cause = { holder: self, power: "grumps" };
    for (let guard = 0; face === 6 && guard < 50 && c.onTrack(self); guard++) {
      c.log(`😒 ${c.poss(self)} No Sixes: ${roller ? `${c.poss(roller)} ` : ""}6 is rerolled`);
      c.used(cause, `nosix ${guard}`);
      c.move(self, 1, "power", cause);
      face = rollD6(c.s);
    }
    return face;
  },
  rollNotes: (c, self) => [`6: rerolled (${c.name(self)} moves 1)`],
};
