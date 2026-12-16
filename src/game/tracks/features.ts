import type { TrackFeature } from "../defs";

/** Space feature modules. Add a new feature type by adding an entry here. */
export const FEATURES: Record<string, TrackFeature> = {
  star: {
    icon: "⭐",
    label: () => "Star: +1 point for stopping here",
    onStop(c, racer) {
      c.addPoints(c.r(racer).owner, c.s.scoring.star, `${c.name(racer)} grabs a star`, undefined, "track");
    },
  },
  arrow: {
    icon: "➡",
    label: (v) => `Arrow ${Number(v) > 0 ? "+" : ""}${v}: move ${Math.abs(Number(v))} ${Number(v) > 0 ? "forward" : "back"}`,
    onStop(c, racer, value) {
      c.log(`${c.name(racer)} hits an arrow (${Number(value) > 0 ? "+" : ""}${value})`, "track");
      c.move(racer, Number(value), "arrow");
    },
  },
  trip: {
    icon: "🪨",
    label: () => "Trip: skip your next main move",
    onStop(c, racer) {
      c.trip(racer, undefined, `${c.name(racer)} stumbles on a rock`);
    },
  },
  whirl: {
    icon: "🌀",
    label: (v) => `Whirl: a tube to space ${v}. Stop here and you warp there (no passing)`,
    // A tube between two spaces; each end lists the other. Riding it is a warp: it doesn't pass anyone.
    // Arriving through a tube doesn't send you straight back.
    onStop(c, racer, value, ev) {
      if (ev.src === "whirl") return;
      const to = Number(value);
      c.warp(racer, to, undefined, `🌀 ${c.name(racer)} rides the whirl ${to > ev.space ? "forward" : "back"} to space ${to}`, "whirl");
    },
  },
  corner: {
    icon: "",
    label: (v) => `Corner ${v}`,
  },
};
