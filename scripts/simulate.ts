// AI-only matches: checks for illegal actions, races that never end, and score sanity. Logs per-racer win rates.
// Usage: npm run simulate [games] [-- --seed N]

import { chooseAction } from "../src/game/ai";
import { actingPlayers, applyAction, createMatch, viewFor } from "../src/game/match";
import { RACERS, ROSTER_IDS } from "../src/game/racers";
import { smartAnswer } from "../src/game/smart";
import type { MatchState } from "../src/game/types";

const games = Number(process.argv[2] ?? 300);
const seedArg = process.argv.indexOf("--seed");
const baseSeed = seedArg > 0 ? Number(process.argv[seedArg + 1]) : 1;
// --smart: seat 0 uses the look-ahead AI for in-race choices (the others use the heuristic). --smart-all: every seat.
const smartAll = process.argv.includes("--smart-all");
const smartSeat0 = smartAll || process.argv.includes("--smart");
// --duo: Tag Team mode (each token is two racers combined).
const duo = process.argv.includes("--duo");
const trackArg = process.argv.indexOf("--track");
const trackId = trackArg > 0 ? process.argv[trackArg + 1] : "fern-gully";
const playersArg = process.argv.indexOf("--players");
const fixedPlayers = playersArg > 0 ? Number(process.argv[playersArg + 1]) : 0;
let seat0Share = 0;
let fairShare = 0;

const stats: Record<string, { races: number; wins: number; seconds: number; points: number }> = {};
for (const id of ROSTER_IDS) stats[id] = { races: 0, wins: 0, seconds: 0, points: 0 };
let errors = 0;
let actions = 0;
let turns = 0;
let racesRun = 0;
let longest = 0;
let overloads = 0;
let engineErrors = 0;
let capped = 0;
let stalled = 0;
const t0 = Date.now();

for (let g = 0; g < games; g++) {
  const n = fixedPlayers || 2 + (g % 5);
  const players = Array.from({ length: n }, (_, i) => ({ name: `AI${i}`, kind: "ai" as const }));
  const s: MatchState = createMatch(players, { trackId, races: 2, duo }, baseSeed * 100003 + g);
  let steps = 0;
  let lastRace = -1;
  while (s.phase !== "done") {
    if (++steps > 20000) {
      console.error(`game ${g}: stuck in phase ${s.phase}`);
      errors++;
      break;
    }
    if (s.race && s.race.index !== lastRace) lastRace = s.race.index;
    const acting = actingPlayers(s);
    if (!acting.length) {
      console.error(`game ${g}: nobody to act in phase ${s.phase}`);
      errors++;
      break;
    }
    const p = acting[0];
    const smart = smartSeat0 && (smartAll || p === 0) ? smartAnswer(s, p) : null;
    const action = smart ? { type: "answer" as const, option: smart } : chooseAction(viewFor(s, p));
    if (!action) {
      console.error(`game ${g}: AI had no action in ${s.phase}`);
      errors++;
      break;
    }
    const before = s.race?.turnCount ?? 0;
    const err = applyAction(s, p, action);
    actions++;
    if (err) {
      console.error(`game ${g}: illegal action ${JSON.stringify(action)}: ${err}`);
      errors++;
      break;
    }
    if (s.race) {
      turns += Math.max(0, s.race.turnCount - before);
      longest = Math.max(longest, s.race.turnCount);
    }
  }
  for (const l of s.log) {
    if (l.text.startsWith("Chaos overload")) overloads++;
    if (l.text.startsWith("⚠")) engineErrors++;
    if (l.text.startsWith("The race has gone on too long")) capped++;
    if (l.text.startsWith("No racer can still finish")) stalled++;
  }
  for (const res of s.results) {
    racesRun++;
    for (const pl of res.places) {
      for (const id of [pl.racer, ...(pl.partner ? [pl.partner] : [])]) {
        stats[id].races++;
        if (pl.place === 1) stats[id].wins++;
        if (pl.place === 2) stats[id].seconds++;
      }
    }
  }
  // Score sanity: every score is an integer and the total is bounded.
  for (const sc of s.scores) if (!Number.isInteger(sc) || sc < -50 || sc > 200) { console.error(`game ${g}: odd score ${sc}`); errors++; }
  if (s.phase === "done" && !s.winners.length) { console.error(`game ${g}: no winners`); errors++; }
  // Points breakdown sanity: each player's per-race totals add up to their final score.
  for (let pl = 0; pl < n; pl++) {
    const sum = s.results.reduce((acc, r) => acc + (r.points.find((b) => b.player === pl)?.total ?? 0), 0);
    if (s.phase === "done" && sum !== s.scores[pl]) { console.error(`game ${g}: breakdown ${sum} != score ${s.scores[pl]}`); errors++; }
  }
  if (s.winners.includes(0)) seat0Share += 1 / s.winners.length;
  fairShare += 1 / n;
}

const rows = Object.entries(stats)
  .filter(([, v]) => v.races)
  .map(([id, v]) => ({ racer: RACERS[id].name, races: v.races, win: ((100 * v.wins) / v.races).toFixed(1) + "%", top2: ((100 * (v.wins + v.seconds)) / v.races).toFixed(1) + "%" }))
  .sort((a, b) => parseFloat(b.win) - parseFloat(a.win));
console.table(rows);
console.log(
  `${games} games, ${racesRun} races, ${turns} turns (avg ${(turns / Math.max(1, racesRun)).toFixed(1)}/race, longest ${longest}), ${actions} actions in ${Date.now() - t0}ms`,
);
console.log(`errors: ${errors}, engine errors: ${engineErrors}, chain overloads: ${overloads}, turn-capped races: ${capped}, ended with no possible finisher: ${stalled}`);
console.log(
  `seat 0 (${smartAll ? "all seats look-ahead" : smartSeat0 ? "look-ahead AI" : "heuristic AI"}) won ${((100 * seat0Share) / games).toFixed(1)}% of games; an even share would be ${((100 * fairShare) / games).toFixed(1)}%`,
);
if (errors || engineErrors) process.exit(1);
