import type { RacerDef } from "../defs";

export const sidekick: RacerDef = {
  id: "sidekick", name: "Sidekick", emoji: "🦸", color: "#d81b60", strength: 2, stage: 1,
  power: "Right Behind You",
  text: "When another racer rolls a 6 for their main move, I move 2 before they move.",
  onEvent(c, self, ev) {
    if (ev.t === "faceFinal" && ev.racer !== self && ev.face === 6) c.move(self, 2, "power", { holder: self, power: "sidekick" });
  },
  rollNotes: (c, self, roller) => (roller !== self ? [`6: ${c.name(self)} moves 2 before you`] : []),
};
