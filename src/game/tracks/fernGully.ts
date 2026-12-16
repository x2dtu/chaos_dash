import type { TrackDef } from "../defs";

export const fernGully: TrackDef = {
  id: "fern-gully",
  name: "Fern Gully Loop",
  length: 30,
  corners: [11, 15],
  spaces: {
    1: { star: true },
    5: { trip: true },
    7: { arrow: 3 },
    11: { corner: 1, arrow: 1 },
    13: { star: true },
    15: { corner: 2 },
    16: { arrow: -4 },
    17: { trip: true },
    23: { arrow: 2 },
    24: { arrow: -2 },
    26: { trip: true },
  },
};
