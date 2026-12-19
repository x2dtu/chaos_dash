import type { RacerDef } from "../defs";
import { OUTSIDE_RACE, RACERS } from "./registry";

export const echo: RacerDef = {
  id: "echo", name: "Echo", emoji: "🔊", color: "#26a69a", strength: 2, stage: 1,
  power: "Encore",
  text: "Before my race, I may choose a racer that won an earlier race and use their power this race. (Race 1: no power.)",
  beforeRace(c, self) {
    // A combined (Tag Team) winner offers both of its racers' powers.
    const winners = [
      ...new Set(c.s.results.flatMap((r) => r.places.filter((pl) => pl.place === 1).flatMap((pl) => [pl.racer, ...(pl.partner ? [pl.partner] : [])]))),
    ].filter((id) => id !== "echo" && !OUTSIDE_RACE.has(id) && !c.ownPowers(self).includes(id) && RACERS[id]);
    if (!winners.length) return;
    const a = c.ask(c.r(self).owner, {
      racer: self,
      tag: "echo",
      prompt: "Encore: copy the power of an earlier race winner?",
      options: [{ id: "skip", label: "No thanks" }, ...winners.map((id) => ({ id, label: `${RACERS[id].emoji} ${RACERS[id].name}: ${RACERS[id].power}` }))],
    });
    if (a !== "skip") c.adopt(self, a);
  },
};
