import type { RacerDef } from "../defs";

export const swapsy: RacerDef = {
  id: "swapsy", name: "Swapsy", emoji: "🔄", color: "#00acc1", strength: 4, stage: 1,
  power: "Switcheroo",
  text: "Instead of rolling for my main move, I may swap spaces with any racer (both warp).",
  mainMoveAlternatives(c, self) {
    const me = c.r(self).pos;
    return c
      .order()
      .filter((o) => o !== self && c.r(o).pos !== me)
      .map((o) => ({ id: o, label: `🔄 Swap with ${c.name(o)} (space ${c.r(o).pos})` }));
  },
  doAlternative(c, self, target) {
    c.swap(self, target, { holder: self, power: "swapsy" });
    c.drain();
  },
};
