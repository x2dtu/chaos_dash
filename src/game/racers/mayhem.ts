import type { RacerDef } from "../defs";

const TABLE = ["1: move 7", "2: last place warps to you", "3: warp to a racer and trip everyone there", "4: move 4 + another turn", "5: the leader moves back 5 (you too, if you lead)", "6: move 6, tripping everyone you pass"];

export const mayhem: RacerDef = {
  id: "mayhem", name: "Mayhem", emoji: "🌪️", color: "#607d8b", strength: 2, stage: 2,
  power: "Spin the Wheel",
  text: "My main-move roll picks what happens:\n1: I move 7.\n2: Last place warps to me.\n3: I warp to another racer and trip everyone there.\n4: I move 4 and take another turn.\n5: The leader moves back 5.\n6: I move 6 and trip everyone I pass.",
  onEvent(c, self, ev) {
    const turn = c.race.turn;
    if (!turn) return;
    const cause = { holder: self, power: "mayhem" };
    if (ev.t === "moved" && ev.racer === self && ev.kind === "main" && turn.flags["mayhem:trip"]) {
      for (const o of ev.passed) c.trip(o, cause);
      return;
    }
    if (ev.t !== "faceFinal" || ev.racer !== self || turn.mainCancelled) return;
    const me = c.r(self).pos;
    switch (ev.face) {
      case 1:
      case 4:
      case 6: {
        const dist = ev.face === 1 ? 7 : ev.face;
        turn.flags["mayhem:dist"] = dist;
        if (ev.face === 6) turn.flags["mayhem:trip"] = true;
        c.log(`🌪️ ${c.poss(self)} Spin the Wheel: ${TABLE[ev.face - 1].slice(3)}`);
        c.used(cause, `face ${ev.face}`);
        if (ev.face === 4) c.extraTurn(self, cause, `🌪️ ${c.name(self)} will take another turn`);
        return;
      }
      case 2: {
        turn.mainCancelled = true;
        const last = c.lastPlace().filter((o) => o !== self);
        c.log(`🌪️ ${c.poss(self)} Spin the Wheel: last place warps over`);
        if (!c.groupWarp(last, me, cause, { text: `🌪️ ${last.map((o) => c.name(o)).join(" & ")} warp${last.length === 1 ? "s" : ""} to ${c.name(self)} (space ${me})` }).length)
          c.log(`Nobody to pull`, "power");
        return;
      }
      case 3: {
        turn.mainCancelled = true;
        // Any other racer counts, including one on my own space (then there's no warp, just the trip).
        const spaces = [...new Set(c.order().filter((o) => o !== self).map((o) => c.r(o).pos))].sort((a, b) => b - a);
        if (!spaces.length) return;
        const a = c.ask(c.r(self).owner, {
          racer: self,
          tag: "mayhem3",
          prompt: "Spin the Wheel: warp to which racer? Everyone there trips.",
          options: spaces.map((s) => ({
            id: String(s),
            label: `${s === me ? "Stay on your space" : `Space ${s}`} (${c.at(s, self).map((o) => c.name(o)).join(" & ")})`,
          })),
        });
        const to = Number(a);
        const victims = c.at(to, self);
        if (to !== me) c.warp(self, to, cause);
        for (const o of victims) c.trip(o, cause);
        return;
      }
      case 5: {
        turn.mainCancelled = true;
        // Every racer tied for the lead moves back, Mayhem included.
        const leaders = c.leaders();
        c.log(`🌪️ ${c.poss(self)} Spin the Wheel: the leader${leaders.length > 1 ? "s move" : " moves"} back 5`);
        for (const o of leaders) c.move(o, -5, "power", cause);
        return;
      }
    }
  },
  ownDistance(c, self, dist) {
    const d = c.race.turn?.racer === self ? c.race.turn.flags["mayhem:dist"] : undefined;
    return typeof d === "number" ? d : dist;
  },
  rollNotes: (_c, self, roller) => (roller === self ? TABLE : []),
};
