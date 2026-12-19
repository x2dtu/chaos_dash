import type { RacerDef } from "../defs";

export const lou: RacerDef = {
  id: "lou", name: "Lucky Lou", emoji: "🍀", color: "#43a047", strength: 3, stage: 1,
  power: "Second Chances",
  text: "While I'm racing, every racer may reroll their main move once per turn. When another racer does, I move 1.",
  rerollGrants: () => 1,
  onEvent(c, self, ev) {
    if (ev.t === "rerolled" && ev.racer !== self) c.move(self, 1, "power", { holder: self, power: "lou" });
  },
  rollNotes: (c, self, roller) => [roller === self ? "You may reroll once" : `You may reroll once (${c.name(self)} moves 1 if you do)`],
};
