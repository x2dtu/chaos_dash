import type { RacerDef } from "../defs";

export const hotshot: RacerDef = {
  id: "hotshot", name: "Hotshot", emoji: "🔥", color: "#ff3d00", strength: 1, stage: 2,
  power: "Redline",
  text: "+1 to my main move for each point my player has. If I start my turn alone in the lead by 4 or more spaces, I'm knocked out.",
  mainMoveModifier: (c, self, roller) => (self === roller ? Math.max(0, c.s.scores[c.r(self).owner]) : 0),
  turnStart(c, self, current) {
    if (self !== current) return;
    const others = c.order().filter((o) => o !== self);
    if (!others.length) return;
    const gap = c.r(self).pos - Math.max(...others.map((o) => c.r(o).pos));
    if (gap >= 4) c.knockOut(self, { holder: self, power: "hotshot" }, `🔥 ${c.name(self)} redlines ${gap} spaces in the lead and burns out! Knocked out`);
  },
  badges(c, self) {
    const others = c.order().filter((o) => o !== self);
    if (!others.length) return [];
    const gap = c.r(self).pos - Math.max(...others.map((o) => c.r(o).pos));
    return gap >= 4 ? [{ racer: self, icon: "🔥⚠", label: "4+ spaces in the lead: knocked out at the start of its turn" }] : [];
  },
};
