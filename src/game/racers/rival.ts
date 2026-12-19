import type { RacerDef } from "../defs";

export const rival: RacerDef = {
  id: "rival", name: "Rival", emoji: "😤", color: "#c62828", strength: 4, stage: 2,
  power: "Anything You Can Do",
  text: "When another racer rolls for its main move, I roll too. If I match, I move that much, after they move.",
  onEvent(c, self, ev) {
    if (ev.t !== "mainRolled" || ev.racer === self) return;
    const cause = { holder: self, power: "rival" };
    const n = c.d6(self);
    c.log(`😤 ${c.name(self)} rolls a ${n}${n === ev.face ? `: a match!` : ` (needed ${ev.face})`}`, "die", { dice: [{ racer: self, face: n }], power: cause });
    if (n === ev.face) c.move(self, n, "power", cause);
  },
};
