import type { RacerDef } from "../defs";

export const guess: RacerDef = {
  id: "guess", name: "Prof. Guess", emoji: "🎓", color: "#5e35b1", strength: 2, stage: 1,
  power: "Called It",
  text: "Before my main move, I may predict my roll. If I'm right, I take another turn right after this one.",
  beforeMainMove(c, self, current) {
    if (self !== current || c.r(self).tripped) return;
    const a = c.ask(c.r(self).owner, {
      racer: self,
      tag: "guess",
      prompt: "Called It: predict your roll?",
      options: [{ id: "skip", label: "No prediction" }, ...[1, 2, 3, 4, 5, 6].map((n) => ({ id: String(n), label: `Predict ${n}` }))],
    });
    if (a === "skip") return;
    c.race.turn!.flags[`guess:${self}`] = Number(a);
    c.log(`${c.name(self)} calls a ${a}!`, "power", { power: { holder: self, power: "guess" } });
  },
  onEvent(c, self, ev) {
    if (ev.t !== "faceFinal" || ev.racer !== self) return;
    if (c.race.turn?.flags[`guess:${self}`] === ev.face)
      c.extraTurn(self, { holder: self, power: "guess" }, `${c.poss(self)} Called It: right! Another turn coming up`);
  },
  rollNotes(c, self, roller) {
    const g = c.race.turn?.flags[`guess:${self}`];
    return roller === self && g !== undefined ? [`You called a ${g}: roll it to take another turn`] : [];
  },
};
