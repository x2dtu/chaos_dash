import type { RacerDef } from "../defs";

export const tagalong: RacerDef = {
  id: "tagalong", name: "Tagalong", emoji: "🎒", color: "#0277bd", strength: 4, stage: 1,
  power: "Hitch a Ride",
  text: "When a racer on my space moves, I may move to the space where they end up.",
  onEvent(c, self, ev) {
    if (ev.t !== "moved" || ev.racer === self) return;
    const me = c.r(self).pos;
    if (me !== ev.from || ev.to === me) return;
    const where = ev.to >= c.track.length ? "the finish" : `space ${ev.to}`;
    if (!c.yesNo(self, "tagalong", `Hitch a Ride: follow ${c.name(ev.racer)} to ${where}?`, "Follow", "Stay")) return;
    c.move(self, ev.to - me, "power", { holder: self, power: "tagalong" });
  },
  badges: (c, self) =>
    c.at(c.r(self).pos, self).map((o) => ({ racer: o, icon: "🎒", label: `${c.name(self)} may follow this racer when it moves` })),
  rollNotes: (c, self, roller) => (roller !== self && c.r(roller).pos === c.r(self).pos ? [`${c.name(self)} may follow you`] : []),
};
