// Heuristic AI. Sees only its own view, so it can't cheat; the same code drives AFK defaults and e2e clients.

import { RACERS } from "./racers";
import { getTrack } from "./tracks";
import type { Action, MatchView, RacerId } from "./types";

const rand = () => Math.random();

export function chooseAction(v: MatchView): Action | null {
  const me = v.you;
  if (!v.acting.includes(me)) return null;
  switch (v.phase) {
    case "draft": {
      const taken = new Set(v.draft.hands.flat());
      const opts = v.draft.revealed.filter((id) => !taken.has(id));
      if (!opts.length) return null;
      const best = opts.map((id) => ({ id, score: RACERS[id].strength + rand() * 1.5 })).sort((a, b) => b.score - a.score)[0];
      return { type: "draft", racer: best.id };
    }
    case "pick": {
      const opts = v.draft.hands[me].filter((id) => !v.used[me].includes(id));
      if (!opts.length) return null;
      // Later races are worth more: usually save the stronger racer(s).
      const want = v.settings.duo ? 2 : 1;
      const sorted = opts.slice().sort((a, b) => RACERS[a].strength - RACERS[b].strength);
      const racers = rand() < 0.7 ? sorted.slice(0, want) : sorted.slice(-want);
      return { type: "pick", racers };
    }
    case "results":
      return { type: "ready" };
    case "race":
      return v.pending && v.pending.player === me ? { type: "answer", option: answerPending(v) } : null;
    default:
      return null;
  }
}

function pos(v: MatchView, id: RacerId): number {
  return v.race?.racers[id]?.pos ?? 0;
}
function onTrack(v: MatchView, id: RacerId) {
  return v.race?.racers[id]?.status === "track";
}
function hasPower(v: MatchView, id: RacerId, powers: string[]) {
  const r = v.race?.racers[id];
  return !!r && [r.id, r.partner, r.extra].some((x) => !!x && powers.includes(x));
}
function mine(v: MatchView, id: RacerId) {
  return v.race?.racers[id]?.owner === v.you;
}

/** Pick an option for the current pending choice. Also used as the AFK/timeout default. */
export function answerPending(v: MatchView): string {
  const p = v.pending!;
  const ids = p.options.map((o) => o.id);
  const has = (id: string) => ids.includes(id);
  const self = p.racer ?? "";
  const myPos = pos(v, self);
  const L = getTrack(v.settings.trackId).length;
  const face = v.race?.turn?.face ?? v.race?.lastDie?.face ?? 3;

  switch (p.tag) {
    case "roll": {
      const stilts = ids.find((id) => id.startsWith("alt:stilts"));
      if (stilts) return stilts;
      const swaps = ids.filter((id) => id.startsWith("alt:swapsy:"));
      if (swaps.length) {
        // Don't swap with someone who can just swap back (Swapsy, or Mimic who would copy the new leader).
        const canSwapBack = (id: RacerId) => hasPower(v, id, ["swapsy", "mimic"]);
        const best = swaps
          .map((id) => ({ id, target: id.split(":")[2] }))
          .filter((x) => !canSwapBack(x.target))
          .map((x) => ({ id: x.id, gain: pos(v, x.target) - myPos }))
          .sort((a, b) => b.gain - a.gain)[0];
        if (best && best.gain >= 5) return best.id;
      }
      return "roll";
    }
    case "reroll": {
      const reroll = ids.find((id) => id.startsWith("reroll:"));
      const uphill = hasPower(v, self, ["uphill"]);
      const lastDie = v.race?.lastDie?.face ?? 3;
      if (reroll && (lastDie <= 2 || (uphill && lastDie === 6))) return reroll;
      return "keep";
    }
    case "brewster":
      return "yes";
    case "boomer":
      return face >= 4 ? "yes" : "no";
    case "guess":
      return has("4") ? "4" : ids[0];
    case "pep":
      return "yes";
    case "clash": {
      const target = ids.find((id) => id !== "skip");
      return target ?? "skip";
    }
    case "tagalong": {
      const m = /space (\d+)|the finish/.exec(p.prompt);
      const to = m?.[1] ? Number(m[1]) : L;
      return to > myPos ? "yes" : "no";
    }
    case "swirl": {
      // Pull the farthest-ahead opponent back to me.
      const best = ids
        .filter((id) => id !== "skip" && !mine(v, id) && onTrack(v, id) && !hasPower(v, id, ["swirl", "mimic"]))
        .map((id) => ({ id, gain: pos(v, id) - myPos }))
        .sort((a, b) => b.gain - a.gain)[0];
      return best && best.gain >= 2 ? best.id : "skip";
    }
    case "crasher": {
      const best = ids
        .filter((id) => id !== "skip")
        .map(Number)
        .sort((a, b) => b - a)[0];
      return best !== undefined && best > myPos ? String(best) : "skip";
    }
    case "oracle":
    case "mysterybox":
    case "mimic": {
      const best = ids.map((id) => ({ id, score: (RACERS[id]?.strength ?? 0) + rand() })).sort((a, b) => b.score - a.score)[0];
      return best.id;
    }
    case "echo":
      return ids.find((id) => id !== "skip") ?? "skip";
    default:
      if (has("yes")) return "yes";
      return ids.find((id) => id !== "skip") ?? ids[0];
  }
}

