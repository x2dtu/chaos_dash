import type { RacerDef } from "../defs";

export const pep: RacerDef = {
  id: "pep", name: "Pep", emoji: "🎉", color: "#ff7043", strength: 2, stage: 1,
  power: "Pep Talk",
  text: "Before my main move, I may make the last-place racer(s) move 2. If I do, I move 1.",
  beforeMainMove(c, self, current) {
    if (self !== current) return;
    const last = c.lastPlace();
    const names = last.map((id) => c.name(id)).join(", ");
    if (!c.yesNo(self, "pep", `Pep Talk: move the last-place racer(s) (${names}) 2, then move 1 yourself?`)) return;
    const cause = { holder: self, power: "pep" };
    for (const o of last) c.move(o, 2, "power", cause);
    c.move(self, 1, "power", cause);
  },
};
