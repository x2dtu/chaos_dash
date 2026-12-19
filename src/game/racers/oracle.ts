import type { RacerDef } from "../defs";

export const oracle: RacerDef = {
  id: "oracle", name: "Oracle", emoji: "🔮", color: "#ab47bc", strength: 2, stage: 1,
  power: "Foresight",
  text: "At the start of my first turn, I predict which racer will win. If that racer finishes 1st, the race ends immediately and I take 2nd.",
  turnStart(c, self, current) {
    if (self !== current || c.mem(self, "oracle")) return;
    const others = c.order().filter((o) => o !== self);
    const pick = c.chooseRacer(self, "oracle", "Foresight: predict which racer will win this race", others);
    if (!pick) return;
    c.setMem(self, "oracle", pick);
    c.log(`🔮 ${c.name(self)} foresees ${c.name(pick)} winning`, "power", { power: { holder: self, power: "oracle" } });
  },
  afterFinish(c, self, racer, place) {
    if (place !== 1 || c.mem(self, "oracle") !== racer || !c.onTrack(self)) return;
    c.log(`🔮 ${c.poss(self)} Foresight comes true! The race ends and ${c.name(self)} takes 2nd`);
    c.used({ holder: self, power: "oracle" }, "foresight");
    c.finish(self);
  },
  badges(c, self) {
    const pred = c.mem<string>(self, "oracle");
    return pred && c.onTrack(pred)
      ? [{ racer: pred, icon: "🔮", label: `${c.name(self)} foresees this racer winning: if it finishes 1st, the race ends and ${c.name(self)} takes 2nd` }]
      : [];
  },
};
