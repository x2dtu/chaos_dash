import type { RacerDef } from "../defs";

export const howler: RacerDef = {
  id: "howler", name: "Howler", emoji: "🐺", color: "#455a64", strength: 3, stage: 2,
  power: "Full Moon",
  text: "If I roll a 1 or 2 for my main move, I become the Big Bad for the rest of the race: every racer I pass is knocked out. I change before moving, so that move already counts.",
  onEvent(c, self, ev) {
    const cause = { holder: self, power: "howler" };
    if (ev.t === "faceFinal" && ev.racer === self && ev.face <= 2 && !c.mem(self, "howler")) {
      c.setMem(self, "howler", true);
      c.log(`🌕 ${c.poss(self)} Full Moon: ${c.name(self)} turns into the Big Bad!`);
      c.used(cause, "transform");
    }
    if (ev.t === "moved" && ev.racer === self && c.mem(self, "howler"))
      for (const o of ev.passed) c.knockOut(o, cause, `🐺 ${c.name(self)} the Big Bad gobbles up ${c.name(o)}! Knocked out`);
  },
  badges: (c, self) => (c.mem(self, "howler") ? [{ racer: self, icon: "🌕", label: "The Big Bad: every racer it passes is knocked out" }] : []),
  rollNotes: (c, self, roller) =>
    roller === self ? (c.mem(self, "howler") ? ["You're the Big Bad: racers you pass are knocked out"] : ["1 or 2: you turn into the Big Bad first (racers you pass are knocked out)"]) : c.mem(self, "howler") ? [] : [],
};
