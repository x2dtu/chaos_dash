import type { RacerDef } from "../defs";

export const crabby: RacerDef = {
  id: "crabby", name: "Crabby", emoji: "🦀", color: "#e53935", strength: 2, stage: 2,
  power: "Wrong Way",
  text: "In last place, my main-move roll is tripled. Anywhere else, my main move goes backwards (not tripled).",
  ownDistance(c, self, dist) {
    // Only a rolled main move is tripled (not a "move N instead").
    const t = c.race.turn;
    return t?.racer === self && t.face !== undefined && c.lastPlace().includes(self) ? dist * 3 : dist;
  },
  mainMoveReverses: (c, self, roller) => roller === self && !c.lastPlace().includes(self),
  rollNotes: (c, self, roller) => (roller === self ? [c.lastPlace().includes(self) ? "In last: your roll is tripled" : "Not in last: your main move goes backwards"] : []),
};
