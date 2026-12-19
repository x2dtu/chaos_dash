import type { RacerDef } from "../defs";

/** Movement counting is handled by the engine (Ctx.move) via `hops`. */
export const hopper: RacerDef = {
  id: "hopper", name: "Hopper", emoji: "🐸", color: "#66bb6a", strength: 3, stage: 1,
  power: "Leapfrog",
  text: "While moving, I don't count spaces that have other racers on them (I hop over them).",
  hops: true,
  rollNotes: (_c, self, roller) => (roller === self ? ["Spaces with racers on them don't count (you hop over them)"] : []),
};
