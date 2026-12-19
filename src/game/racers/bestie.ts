import type { RacerDef } from "../defs";

export const bestie: RacerDef = {
  id: "bestie", name: "Bestie", emoji: "🫶", color: "#ff80ab", strength: 2, stage: 2,
  power: "BFF",
  text: "Before the race, I pick an opposing racer. When I start my turn within 5 spaces of them, I warp to their space.",
  beforeRace(c, self) {
    const opp = c.order().filter((o) => c.r(o).owner !== c.r(self).owner);
    const pick = c.chooseRacer(self, "bestie", "BFF: pick your best friend for this race", opp);
    if (!pick) return;
    c.setMem(self, "bestie", pick);
    c.log(`🫶 ${c.name(self)} picks ${c.name(pick)} as a BFF`, "power", { power: { holder: self, power: "bestie" } });
  },
  turnStart(c, self, current) {
    const bff = c.mem<string>(self, "bestie");
    if (self !== current || !bff || !c.onTrack(bff)) return;
    const d = c.r(bff).pos - c.r(self).pos;
    if (d !== 0 && Math.abs(d) <= 5) c.warp(self, c.r(bff).pos, { holder: self, power: "bestie" }, `🫶 ${c.poss(self)} BFF: ${c.name(self)} warps to ${c.name(bff)} (space ${c.r(bff).pos})`);
  },
  badges(c, self) {
    const bff = c.mem<string>(self, "bestie");
    return bff && c.onTrack(bff) ? [{ racer: bff, icon: "🫶", label: `${c.poss(self)} BFF: within 5 spaces at the start of its turn, ${c.name(self)} warps here` }] : [];
  },
};
