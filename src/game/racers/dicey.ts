import type { RacerDef } from "../defs";

export const dicey: RacerDef = {
  id: "dicey", name: "Dicey", emoji: "🎲", color: "#00796b", strength: 1, stage: 2,
  power: "Fistful",
  text: "I roll six dice for my main move and move by any number that came up at least twice (one number, not a sum). No match means no move.",
  mainDice: () => 6,
  pickFromDice(c, self, faces) {
    const pairs = [...new Set(faces)].filter((f) => faces.filter((x) => x === f).length >= 2).sort((a, b) => b - a);
    if (!pairs.length) {
      c.log(`🎲 ${c.poss(self)} Fistful: no number came up twice`);
      c.used({ holder: self, power: "dicey" }, "nopair");
      return null;
    }
    const pick = Number(
      c.ask(c.r(self).owner, {
        racer: self,
        tag: "dicey",
        prompt: `Fistful: you rolled ${faces.join(", ")}. Move by which number?`,
        options: pairs.map((f) => ({ id: String(f), label: `Move ${f} (rolled ${faces.filter((x) => x === f).length}×)` })),
      }),
    );
    c.log(`🎲 ${c.poss(self)} Fistful: moves ${pick}`);
    return pick;
  },
  rollNotes: (_c, self, roller) => (roller === self ? ["You roll six dice and move by a number that came up at least twice"] : []),
};
