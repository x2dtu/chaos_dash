import type { RacerDef } from "../defs";

export const boing: RacerDef = {
  id: "boing", name: "Boing", emoji: "🦘", color: "#c77b30", strength: 2, stage: 2,
  power: "Bounce Back",
  text: "If I end my turn exactly 1 space behind any racer, I take another turn.",
  onEvent(c, self, ev) {
    if (ev.t !== "turnEnd" || ev.racer !== self) return;
    const ahead = c.at(c.r(self).pos + 1, self);
    if (!ahead.length) return;
    c.extraTurn(self, { holder: self, power: "boing" }, `🦘 ${c.poss(self)} Bounce Back: right behind ${ahead.map((o) => c.name(o)).join(" & ")}, so another turn`);
  },
  badges(c, self) {
    return c.at(c.r(self).pos + 1, self).length ? [{ racer: self, icon: "🦘", label: "1 space behind a racer: ends its turn here for another turn" }] : [];
  },
};
