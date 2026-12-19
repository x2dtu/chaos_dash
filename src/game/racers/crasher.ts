import type { RacerDef } from "../defs";

export const crasher: RacerDef = {
  id: "crasher", name: "Crasher", emoji: "🥳", color: "#ef6c00", strength: 3, stage: 1,
  power: "Party Crash",
  text: "Before my main move, I may warp to any space with exactly 2 racers on it.",
  beforeMainMove(c, self, current) {
    if (self !== current) return;
    const me = c.r(self).pos;
    const counts = new Map<number, number>();
    for (const o of c.order()) if (o !== self) counts.set(c.r(o).pos, (counts.get(c.r(o).pos) ?? 0) + 1);
    const spaces = [...counts].filter(([s, n]) => n === 2 && s !== me).map(([s]) => s).sort((a, b) => b - a);
    if (!spaces.length) return;
    const a = c.ask(c.r(self).owner, {
      racer: self,
      tag: "crasher",
      prompt: "Party Crash: warp to a space with exactly 2 racers?",
      options: [
        { id: "skip", label: "Don't" },
        ...spaces.map((s) => ({ id: String(s), label: `Warp to space ${s} (${c.at(s).map((o) => c.name(o)).join(" & ")})` })),
      ],
    });
    if (a !== "skip") c.warp(self, Number(a), { holder: self, power: "crasher" });
  },
};
