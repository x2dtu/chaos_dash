import type { RacerDef } from "../defs";

export const daredevil: RacerDef = {
  id: "daredevil", name: "Daredevil", emoji: "🏍️", color: "#d32f2f", strength: 2, stage: 2,
  power: "One More!",
  text: "After my main-move roll, I can keep rolling and adding. If a roll isn't higher than the one before it, I don't move at all.",
  extendRoll(c, self, face) {
    const turn = c.race.turn!;
    const cause = { holder: self, power: "daredevil" };
    let last = face;
    let total = face;
    for (let k = 1; k < 7; k++) {
      turn.flags["daredevil:last"] = last;
      turn.flags["daredevil:total"] = total;
      if (last >= 6) break; // nothing can beat a 6
      if (!c.yesNo(self, "daredevil", `One More!: you're at ${total} (last roll ${last}). Roll again? It must beat ${last}.`, `Roll again (beat ${last})`, `Stop at ${total}`)) break;
      const n = c.d6(self);
      turn.faces = [...(turn.faces ?? []), n];
      c.log(`🏍️ ${c.name(self)} rolls again: ${n}`, "die", { dice: [{ racer: self, face: n }], power: cause });
      // Each roll counts as rolled for other powers.
      c.emit({ t: "faceFinal", racer: self, face: n, die: k });
      c.drain();
      if (turn.mainCancelled || !c.onTrack(self)) return null;
      if (n <= last) {
        c.log(`🏍️ ${c.poss(self)} One More!: ${n} doesn't beat ${last}. Wipeout, no move!`);
        c.used(cause, "bust");
        return null;
      }
      total += n;
      last = n;
      c.used(cause, `more ${total}`);
    }
    return total;
  },
};
