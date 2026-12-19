import type { RacerDef } from "../defs";
import type { Ctx } from "../race";

/** The racer to my left: the next token in turn order (seat order, each player's racers in their order), skipping knocked-out racers. */
export function leftOf(c: Ctx, self: string): string | null {
  const all = c.slots(c.r(self).owner);
  const i = all.indexOf(self);
  const after = [...all.slice(i + 1), ...all.slice(0, i)];
  return after.find((id) => c.r(id).status !== "out") ?? null;
}

export const mentor: RacerDef = {
  id: "mentor", name: "Mentor", emoji: "🦉", color: "#8d6e63", strength: 3, stage: 2,
  power: "Wise Words",
  text: "The racer to my left (next in turn order) gets +2 to its main move. If it finishes 1st, I get 3 points.",
  mainMoveModifier: (c, self, roller) => (roller !== self && leftOf(c, self) === roller ? 2 : 0),
  afterFinish(c, self, racer, place) {
    if (place === 1 && racer !== self && leftOf(c, self) === racer)
      c.addPoints(c.r(self).owner, 3, `🦉 ${c.poss(self)} Wise Words: ${c.name(racer)} won`, { holder: self, power: "mentor" }, "power");
  },
  badges(c, self) {
    const t = leftOf(c, self);
    return t && c.onTrack(t) ? [{ racer: t, icon: "🦉", label: `${c.poss(self)} student: +2 to its main move; if it wins, ${c.name(self)} gets 3 points` }] : [];
  },
};
