import type { RacerDef } from "../defs";

export const wiggles: RacerDef = {
  id: "wiggles", name: "Wiggles", emoji: "🐛", color: "#9ccc65", strength: 2, stage: 1,
  power: "Inch Along",
  text: "When another racer rolls a 1 for their main move, they don't move it, and I move 1.",
  onEvent(c, self, ev) {
    if (ev.t !== "faceFinal" || ev.racer === self || ev.face !== 1 || !c.race.turn || c.race.turn.mainCancelled) return;
    const cause = { holder: self, power: "wiggles" };
    c.race.turn.mainCancelled = true;
    c.log(`${c.poss(self)} Inch Along: ${c.name(ev.racer)} doesn't move the 1`);
    c.used(cause, `cancel ${ev.racer}`);
    c.move(self, 1, "power", cause);
  },
  rollNotes: (c, self, roller) => (roller !== self ? [`1: ${c.name(self)} cancels your move and moves 1`] : []),
};
