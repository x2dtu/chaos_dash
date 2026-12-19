import type { RacerDef } from "../defs";

export const trader: RacerDef = {
  id: "trader", name: "Trader", emoji: "🤝", color: "#2e7d32", strength: 2, stage: 2,
  power: "Deal!",
  text: "When I end my turn within 1 space of another racer, I can trade: their player controls me, my player controls them. Tokens stay put.",
  onEvent(c, self, ev) {
    if (ev.t !== "turnEnd" || ev.racer !== self) return;
    const me = c.r(self);
    const near = c.order().filter((o) => o !== self && c.r(o).owner !== me.owner && Math.abs(c.r(o).pos - me.pos) <= 1);
    const t = c.chooseRacer(self, "trader", "Deal!: trade racers with another player?", near, "No deal");
    if (!t) return;
    const other = c.r(t);
    const [a, b] = [me.owner, other.owner];
    const [sa, sb] = [me.seq, other.seq];
    me.owner = b;
    other.owner = a;
    // Each player's turn slot stays where it was: the traded token takes the place of the one given away.
    me.seq = sb;
    other.seq = sa;
    c.log(`🤝 ${c.poss(self)} Deal!: ${c.pname(a)} now controls ${c.name(t)}, and ${c.pname(b)} controls ${c.name(self)}`, "power");
    c.used({ holder: self, power: "trader" }, `trade ${self} ${t}`);
  },
};
