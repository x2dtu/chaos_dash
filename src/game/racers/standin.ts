import type { RacerDef } from "../defs";
import { OUTSIDE_RACE, RACERS } from "./registry";

export const standin: RacerDef = {
  id: "standin", name: "Stand-In", emoji: "🎭", color: "#7b1fa2", strength: 3, stage: 2,
  power: "Method Acting",
  text: "Before the race, I copy the power of another racer in this race (my own player's racers count).",
  beforeRace(c, self) {
    const mine = c.ownPowers(self);
    const opts: string[] = [];
    for (const o of c.order()) {
      if (o === self) continue;
      for (const p of c.lentPowers(o)) if (p !== "standin" && !OUTSIDE_RACE.has(p) && !mine.includes(p) && !opts.includes(p) && RACERS[p]) opts.push(p);
    }
    if (!opts.length) return;
    const pick = c.ask(c.r(self).owner, {
      racer: self,
      tag: "standin",
      prompt: "Method Acting: whose power do you copy for this race?",
      options: opts.map((p) => ({ id: p, label: `${RACERS[p].emoji} ${RACERS[p].name}: ${RACERS[p].power}. ${RACERS[p].text}` })),
    });
    c.adopt(self, pick);
  },
};
