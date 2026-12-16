import type { TrackDef } from "../defs";

/** Whirls are tubes between two spaces: list each end with the other end's space. */
export const whirlpoolBay: TrackDef = {
  id: "whirlpool-bay",
  name: "Whirlpool Bay",
  length: 30,
  corners: [11, 15],
  spaces: {
    1: { star: true },
    3: { whirl: 9 },
    6: { trip: true },
    9: { whirl: 3 },
    11: { corner: 1 },
    13: { star: true },
    14: { whirl: 18 },
    15: { corner: 2, whirl: 21 },
    17: { arrow: -2 },
    18: { whirl: 14 },
    19: { trip: true },
    21: { whirl: 15 },
    23: { star: true },
    24: { whirl: 28 },
    27: { trip: true },
    28: { whirl: 24 },
  },
};
