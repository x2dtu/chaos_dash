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
      let racers = rand() < 0.7 ? sorted.slice(0, want) : sorted.slice(-want);
      // Comeback Kid races again in every later race, so send it out first.
      if (opts.includes("comebackkid") && v.results.length < v.settings.races - 1 && !racers.includes("comebackkid"))
        racers = ["comebackkid", ...racers.filter((id) => id !== "comebackkid")].slice(0, want);
      if (racers.length < want) racers = [...racers, ...sorted.filter((id) => !racers.includes(id))].slice(0, want);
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
      // The last racer on the track ends the race and takes its place rather than playing on.
      if (has("finishNow")) return "finishNow";
      // Bluffer can't roll: its secret die is the main move.
      const bluff = ids.find((id) => id.startsWith("alt:bluffer"));
      if (bluff && !has("roll")) return bluff;
      const stilts = ids.find((id) => id.startsWith("alt:stilts"));
      if (stilts) return stilts;
      const digby = ids.find((id) => id.startsWith("alt:digby"));
      if (digby) return digby;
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
      return has("roll") ? "roll" : ids[0];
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
      const racers = Object.values(v.race?.racers ?? {}).filter((r) => r.status === "track");
      const opp = ids.filter((id) => id !== "skip" && !mine(v, id) && onTrack(v, id) && !hasPower(v, id, ["swirl", "mimic"]));
      // Pulling Boulder onto my space shoves me back a space (maybe onto a rock): only when it's about to win.
      const nearWin = (id: string) => pos(v, id) >= L - 8;
      const ahead = opp
        .filter((id) => pos(v, id) > myPos && (!hasPower(v, id, ["boulder"]) || nearWin(id)))
        .map((id) => ({ id, gain: pos(v, id) - myPos }))
        .sort((a, b) => b.gain - a.gain)[0];
      if (ahead && ahead.gain >= 2) return ahead.id;
      // An opponent's Underdog alone in last scores every turn. Pulling it past another racer ends that
      // (it's no longer last), worth it if it doesn't gain much ground.
      const minPos = Math.min(...racers.map((r) => r.pos));
      const dog = opp.find(
        (id) =>
          hasPower(v, id, ["underdog"]) &&
          pos(v, id) === minPos &&
          racers.filter((r) => r.pos === minPos).length === 1 &&
          racers.some((r) => r.id !== id && r.id !== self && r.pos < myPos) &&
          myPos - pos(v, id) <= 4,
      );
      return dog ?? "skip";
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
    case "banana": {
      // Trip a leader that isn't ours.
      return ids.find((id) => id !== "skip" && !mine(v, id)) ?? "skip";
    }
    case "naysayer": {
      // Boo a good roll by an opponent.
      const roller = v.race?.turn?.racer;
      return roller && !mine(v, roller) && (v.race?.lastDie?.face ?? 0) >= 4 ? "yes" : "no";
    }
    case "inky": {
      // Worth it once opponents are well ahead.
      const gain = Object.values(v.race?.racers ?? {})
        .filter((r) => r.status === "track" && r.owner !== v.you)
        .reduce((a, r) => a + Math.max(0, r.pos - myPos), 0);
      return gain >= 8 ? "yes" : "no";
    }
    case "tokenOrder":
      // Mentor wants to be last so its student belongs to another player.
      return ids.find((id) => !hasPower(v, id, ["mentor"])) ?? ids[0];
    case "bluffer":
    case "bluffGuess": {
      const x = rand();
      return x < 0.5 ? "6" : x < 0.8 ? "5" : "4";
    }
    case "dicey":
      return ids.map(Number).sort((a, b) => b - a)[0].toString();
    case "daredevil": {
      const f = v.race?.turn?.flags ?? {};
      return Number(f["daredevil:last"] ?? 6) <= 3 && Number(f["daredevil:total"] ?? 99) <= 6 ? "yes" : "no";
    }
    case "trader": {
      // Take a racer that's ahead of mine.
      const best = ids
        .filter((id) => id !== "skip")
        .map((id) => ({ id, gain: pos(v, id) - myPos }))
        .sort((a, b) => b.gain - a.gain)[0];
      return best && best.gain > 0 ? best.id : "skip";
    }
    case "lastRacer":
      return "finishNow";
    case "pounce":
      return "yes";
    case "prima":
      // Prefer swapping with an opponent; ties among leaders: any.
      return ids.find((id) => !mine(v, id)) ?? ids[0];
    case "mayhem3": {
      // Warp to the farthest space ahead (trips whoever is there).
      const best = ids.map(Number).sort((a, b) => b - a)[0];
      return String(best);
    }
    case "bestie": {
      // A BFF I'll keep warping onto: avoid racers whose space hurts on arrival (Boulder puts me behind, maybe on a
      // rock; Old Bramble trips; Innkeeper charges a point or trips). Prefer strong racers that tend to run ahead.
      const hazard = ["boulder", "bramble", "innkeeper"];
      const best = ids
        .map((id) => ({ id, score: (RACERS[id]?.strength ?? 0) - (hasPower(v, id, hazard) ? 10 : 0) + rand() }))
        .sort((a, b) => b.score - a.score)[0];
      return best.id;
    }
    case "standin": {
      // Long-term picks: the strongest-looking option (Bestie: the opponent racer most likely to run ahead).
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

