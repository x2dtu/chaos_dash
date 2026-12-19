import type { RacerDef } from "../defs";

export const magnet: RacerDef = {
  id: "magnet", name: "Magnet", emoji: "🧲", color: "#c62828", strength: 3, stage: 1,
  power: "Pull",
  text: "Before my main move, every other racer moves 1 space toward me. Then I get +1 to my main move for each other racer on my space.",
  beforeMainMove(c, self, current) {
    if (self !== current) return;
    const cause = { holder: self, power: "magnet" };
    for (const o of c.order()) {
      if (o === self) continue;
      const me = c.r(self).pos;
      const p = c.r(o).pos;
      if (p !== me) c.move(o, p < me ? 1 : -1, "power", cause);
    }
  },
  mainMoveModifier(c, self, roller) {
    return roller === self ? c.at(c.r(self).pos, self).length : 0;
  },
  badges(c, self) {
    if (c.race.current === self && c.race.turn?.flags[`bmm:${self}:magnet`]) return [];
    const me = c.r(self).pos;
    return c
      .order()
      .filter((o) => o !== self && c.r(o).pos !== me)
      .map((o) => {
        const fwd = c.r(o).pos < me;
        return { racer: o, icon: fwd ? "🧲+1" : "🧲−1", label: `${c.poss(self)} Pull: moves 1 ${fwd ? "forward" : "back"} before ${c.poss(self)} next main move` };
      });
  },
};
