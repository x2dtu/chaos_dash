import type { RacerDef } from "../defs";

export const gremlin: RacerDef = {
  id: "gremlin", name: "Gremlin", emoji: "👺", color: "#558b2f", strength: 2, stage: 2,
  power: "Monkey Wrench",
  text: "When another racer rolls a 3 for its main move, it moves backwards by its full amount.",
  mainMoveReverses(c, self, roller) {
    const t = c.race.turn;
    // Any 3 among the dice rolled for the move (Dicey's six, each of Daredevil's rolls).
    return roller !== self && t?.racer === roller && t.face !== undefined && (t.faces ?? [t.face]).includes(3);
  },
  rollNotes: (c, self, roller) => (roller !== self ? [`3: ${c.name(self)} sends you backwards`] : []),
};
