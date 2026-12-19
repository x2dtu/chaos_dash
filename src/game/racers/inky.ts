import type { RacerDef } from "../defs";

export const inky: RacerDef = {
  id: "inky", name: "Inky", emoji: "🦑", color: "#ad1457", strength: 2, stage: 2,
  power: "All Hands",
  text: "Once per race, at the start of my turn, I can pull every other racer to my space and trip them all. Arriving together doesn't count as stopping together.",
  turnStart(c, self, current) {
    if (self !== current || c.mem(self, "inky")) return;
    const others = c.order().filter((o) => o !== self);
    if (!others.length) return;
    if (!c.yesNo(self, "inky", "All Hands: pull every other racer to your space and trip them? (once per race)", "Pull them in", "Not yet")) return;
    c.setMem(self, "inky", true);
    const cause = { holder: self, power: "inky" };
    const me = c.r(self).pos;
    c.groupWarp(others, me, cause, { apart: true, text: `🦑 ${c.poss(self)} All Hands: everyone is pulled to space ${me}!` });
    for (const o of others) c.trip(o, cause);
  },
  badges: (c, self) => (c.mem(self, "inky") ? [] : [{ racer: self, icon: "🦑", label: "All Hands not used yet: can pull everyone here and trip them" }]),
};
