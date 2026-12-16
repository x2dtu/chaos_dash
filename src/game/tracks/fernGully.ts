import type { TrackDef } from "../defs";

export const fernGully: TrackDef = {
  id: "fern-gully",
  name: "Fern Gully Loop",
  length: 30,
  corners: [11, 15],
  spaces: {
    2: { star: true },
    5: { arrow: 2 },
    8: { trip: true },
    11: { corner: 1 },
    13: { star: true },
    15: { corner: 2 },
    17: { arrow: 3 },
    19: { trip: true },
    21: { arrow: -3 },
    23: { arrow: 1 },
    25: { star: true },
    27: { trip: true },
  },
};
