import type { RacerDef } from "../defs";

export const prima: RacerDef = {
  id: "prima", name: "Prima", emoji: "👑", color: "#d4a017", strength: 4, stage: 2,
  power: "Spotlight",
  text: "At the start of my turn: if I'm in last place, I swap spaces with the leader. Otherwise I swap with the last-place racer.",
  turnStart(c, self, current) {
    if (self !== current || c.order().length < 2) return;
    const me = c.r(self).pos;
    const last = c.lastPlace();
    const toLead = last.includes(self);
    const targets = (toLead ? c.leaders() : last).filter((o) => o !== self && c.r(o).pos !== me);
    if (!targets.length) return;
    const t = c.chooseRacer(self, "prima", `Spotlight: swap with which ${toLead ? "leader" : "last-place racer"}?`, targets);
    if (!t) return;
    // Don't just undo my last swap (same racers, same two spaces): two racers could trade back and forth forever.
    const key = [self, t].sort().join("|") + "|" + [me, c.r(t).pos].sort((a, b) => a - b).join("|");
    if (c.mem(self, "prima:last") === key) {
      c.log(`${c.poss(self)} Spotlight: swapping back with ${c.name(t)} would just undo the last swap, so no swap`, "power");
      return;
    }
    c.setMem(self, "prima:last", key);
    c.swap(self, t, { holder: self, power: "prima" });
  },
};
