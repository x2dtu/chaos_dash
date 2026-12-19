import type { RacerDef } from "../defs";

export const bramble: RacerDef = {
  id: "bramble", name: "Old Bramble", emoji: "🌵", color: "#2e7d32", strength: 3, stage: 1,
  power: "Thornpatch",
  text: "A racer that stops on my space trips. When I stop on a racer's space, that racer trips.",
  onEvent(c, self, ev) {
    if (ev.t !== "stopped") return;
    const cause = { holder: self, power: "bramble" };
    if (ev.racer === self) {
      for (const o of ev.others) if (c.onTrack(o) && c.r(o).pos === ev.space) c.trip(o, cause);
    } else if (ev.others.includes(self) && c.r(self).pos === ev.space) {
      c.trip(ev.racer, cause);
    }
  },
  boardMarks: (c, self) => [{ space: c.r(self).pos, icon: "🌵", label: `${c.poss(self)} Thornpatch: stop here and you trip` }],
};
