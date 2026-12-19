import type { RacerDef } from "../defs";

export const pounce: RacerDef = {
  id: "pounce", name: "Pounce", emoji: "🐈", color: "#9e9e9e", strength: 4, stage: 2,
  power: "On Your Tail",
  text: "At the start of my turn, I can warp to the space just behind the next racer ahead of me. I still make my main move.",
  turnStart(c, self, current) {
    if (self !== current) return;
    const me = c.r(self).pos;
    const ahead = c.order().filter((o) => c.r(o).pos > me).map((o) => c.r(o).pos);
    if (!ahead.length) return;
    const next = Math.min(...ahead);
    const to = next - 1;
    if (to <= me) return;
    if (c.yesNo(self, "pounce", `On Your Tail: warp to space ${to}, just behind ${c.at(next).map((o) => c.name(o)).join(" & ")}?`, `Warp to ${to}`, "Stay"))
      c.warp(self, to, { holder: self, power: "pounce" });
  },
};
