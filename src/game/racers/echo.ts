import type { RacerDef } from "../defs";
import { RACERS } from "./registry";

export const echo: RacerDef = {
  id: "echo", name: "Echo", emoji: "🔊", color: "#26a69a", strength: 2,
  power: "Encore",
  text: "Before my race, I may choose a racer that won an earlier race and use their power this race. (Race 1: no power.)",
  beforeRace(c, self) {
    const winners = [...new Set(c.s.results.flatMap((r) => r.winners))].filter((id) => id !== "echo" && RACERS[id]);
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
