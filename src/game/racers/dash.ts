import type { RacerDef } from "../defs";

export const dash: RacerDef = {
  id: "dash", name: "Dash", emoji: "⚡", color: "#fdd835", strength: 4, stage: 1,
  power: "Showboat",
  text: "+2 to my main move. But if I start my turn alone in the lead, I skip my main move.",
  mainMoveModifier: (_c, self, roller) => (roller === self ? 2 : 0),
  turnStart(c, self, current) {
    if (self !== current) return;
    const l = c.leaders();
    if (l.length === 1 && l[0] === self) c.race.turn!.flags[`dashSkip:${self}`] = true;
  },
  skipMainMove: (c, self, current) => self === current && !!c.race.turn?.flags[`dashSkip:${self}`],
  badges(c, self) {
    const l = c.leaders();
    return l.length === 1 && l[0] === self ? [{ racer: self, icon: "⚡💤", label: "Alone in the lead: will skip the next main move" }] : [];
  },
};
