import type { RacerDef } from "../defs";
import type { Ctx } from "../race";

/** Offer a challenge against one of `targets`; both roll, the higher roll moves 2 (Clash wins ties). */
function enGarde(c: Ctx, self: string, targets: string[]) {
  if (!targets.length) return;
  const t = c.chooseRacer(self, "clash", "En Garde! Challenge a racer on your space?", targets, "No challenge");
  if (!t) return;
  const a = c.d6(self);
  const b = c.d6(t);
  const winner = a >= b ? self : t;
  c.log(`⚔️ ${c.name(self)} challenges ${c.name(t)}: ${a} vs ${b}. ${c.name(winner)} wins!`, "die", {
    power: { holder: self, power: "clash" },
    dice: [
      { racer: self, face: a },
      { racer: t, face: b },
    ],
  });
  c.move(winner, 2, "power", { holder: self, power: "clash" });
}

export const clash: RacerDef = {
  id: "clash", name: "Sir Clash", emoji: "⚔️", color: "#b0bec5", strength: 3, stage: 1,
  power: "En Garde!",
  text: "When a racer shares my space, I may challenge them. We both roll; the higher roll moves 2. I win ties.",
  // Everyone shares the Start space when the race begins, so Clash may challenge before the first roll.
  beforeRace(c, self) {
    enGarde(c, self, c.at(c.r(self).pos, self));
  },
  onEvent(c, self, ev) {
    if (ev.t !== "stopped") return;
    const me = c.r(self).pos;
    let targets: string[] = [];
    if (ev.racer === self) targets = ev.others.filter((o) => c.onTrack(o) && c.r(o).pos === me);
    else if (ev.others.includes(self) && me === ev.space && c.onTrack(ev.racer) && c.r(ev.racer).pos === me) targets = [ev.racer];
    enGarde(c, self, targets);
  },
};
