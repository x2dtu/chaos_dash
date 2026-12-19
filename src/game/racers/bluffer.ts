import type { RacerDef } from "../defs";

export const bluffer: RacerDef = {
  id: "bluffer", name: "Bluffer", emoji: "🃏", color: "#311b92", strength: 1, stage: 2,
  power: "Poker Face",
  text: "Instead of rolling, I secretly set my die to 1–6. The player to my right guesses; if they're right, I don't move. Setting the die isn't a roll.",
  replacesRoll: true,
  mainMoveAlternatives: () => [{ id: "set", label: "🃏 Secretly set your die" }],
  doAlternative(c, self) {
    const cause = { holder: self, power: "bluffer" };
    const owner = c.r(self).owner;
    const n = c.s.players.length;
    // The choice lives only in the server's replay answers: never in the view or the log until the guess is in.
    const set = Number(
      c.ask(owner, {
        racer: self,
        tag: "bluffer",
        prompt: "Poker Face: secretly set your die",
        options: [1, 2, 3, 4, 5, 6].map((k) => ({ id: String(k), label: `Set it to ${k}` })),
      }),
    );
    const guesser = (owner - 1 + n) % n;
    c.log(`🃏 ${c.name(self)} secretly sets the die. ${c.pname(guesser)} has to guess it`, "power", { power: cause });
    const guess = Number(
      c.ask(guesser, {
        racer: self,
        tag: "bluffGuess",
        prompt: `${c.poss(self)} Poker Face: guess the number ${c.name(self)} set. Guess right and it doesn't move.`,
        options: [1, 2, 3, 4, 5, 6].map((k) => ({ id: String(k), label: `Guess ${k}` })),
      }, true),
    );
    if (guess === set) {
      c.log(`🃏 ${c.pname(guesser)} guesses ${guess}: right! ${c.name(self)} doesn't move`, "power");
      c.used(cause, `caught ${self}`);
      return;
    }
    c.log(`🃏 ${c.pname(guesser)} guesses ${guess}, but it was a ${set}: ${c.name(self)} moves ${set}`, "power");
    c.used(cause, `bluff ${self} ${set}`);
    c.drain();
    c.mainMoveDistance(self, set);
  },
};
