// Stand-in test against a running server: Bob disconnects mid-race, the host lets an AI play his seat,
// the game keeps going, then Bob rejoins with the same session and takes his seat back. Then a rematch.
// Usage: npm start (in another terminal), then: npm run e2e:standin [-- url]
import { randomUUID } from "node:crypto";
import { io, type Socket } from "socket.io-client";
import { chooseAction } from "../src/game/ai";
import type { RoomUpdate } from "../src/server/protocol";

const url = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "http://127.0.0.1:3000";
const ack = <T>(s: Socket, ev: string, payload?: unknown) => new Promise<T>((r) => s.emit(ev, payload, r));
const fail = (msg: string) => {
  console.error("FAIL:", msg);
  process.exit(1);
};
const step = (msg: string) => console.log(" ✓", msg);

/** Plays a seat with the AI's choices; resolves `until(update)` checks as updates arrive. */
function drive(s: Socket, name: string) {
  let latest: RoomUpdate | null = null;
  let busy = false;
  let actedRev = -1;
  const waiters: { test: (u: RoomUpdate) => boolean; resolve: (u: RoomUpdate) => void }[] = [];
  const tryAct = async () => {
    const g = latest?.game;
    if (!g || busy || g.phase === "done" || g.you < 0 || !g.acting.includes(g.you) || latest!.rev <= actedRev) return;
    if (g.players[g.you].kind !== "human") return;
    busy = true;
    actedRev = latest!.rev;
    const action = chooseAction(g);
    if (action) {
      const res = await ack<{ error?: string; rev?: number }>(s, "game:action", action);
      if (res.rev) actedRev = res.rev - 1;
      if (res.error) console.warn(`  ${name}: action rejected: ${res.error}`);
    }
    busy = false;
    void tryAct();
  };
  s.on("room:update", (u: RoomUpdate) => {
    if (!latest || u.rev >= latest.rev) latest = u;
    for (const w of waiters.splice(0)) (w.test(u) ? w.resolve(u) : waiters.push(w));
    void tryAct();
  });
  const until = (test: (u: RoomUpdate) => boolean, what: string, ms = 120_000) =>
    new Promise<RoomUpdate>((resolve, reject) => {
      if (latest && test(latest)) return resolve(latest);
      waiters.push({ test, resolve });
      setTimeout(() => reject(new Error(`timed out waiting for: ${what}`)), ms).unref();
    });
  return { until };
}

async function main() {
  const tokens = [randomUUID(), randomUUID()];
  const alice = io(url);
  let bob = io(url);
  const { code } = await ack<{ code: string }>(alice, "room:create", { name: "Alice", token: tokens[0] });
  await ack(alice, "room:join", { code, name: "Alice", token: tokens[0] });
  await ack(bob, "room:join", { code, name: "Bob", token: tokens[1] });
  alice.emit("room:addAi");
  alice.emit("room:settings", { slowAi: false });
  const a = drive(alice, "Alice");
  drive(bob, "Bob");
  const start = await ack<{ error?: string }>(alice, "room:start");
  if (start.error) fail(start.error);

  await a.until((u) => u.game?.phase === "race" && (u.game.race?.turnCount ?? 0) >= 2, "race 1 underway");
  step("race 1 underway");

  bob.close();
  await a.until((u) => u.lobby.seats[1]?.connected === false, "Bob shown offline");
  step("Bob is shown offline");

  alice.emit("room:standIn", 1);
  const s1 = await a.until((u) => u.game?.players[1].kind === "ai", "AI stands in for Bob");
  step("host let the AI play Bob's seat");

  // The game keeps moving while Bob is away: several more turns are played.
  const t0 = s1.game!.race?.turnCount ?? 0;
  const r0 = s1.game!.results.length;
  await a.until((u) => (u.game?.results.length ?? 0) > r0 || (u.game?.race?.turnCount ?? 0) >= t0 + 4 || u.game?.phase === "done", "game continues without Bob");
  step("game continued without waiting for Bob");

  bob = io(url);
  const b2 = drive(bob, "Bob");
  await ack(bob, "room:join", { code, name: "Bob", token: tokens[1] });
  const back = await b2.until((u) => !!u.game && u.game.you === 1 && u.game.players[1].kind === "human", "Bob takes his seat back");
  if (back.game!.you !== 1) fail("Bob rejoined as a spectator");
  step("Bob rejoined and took his seat back");

  const final = await a.until((u) => u.game?.phase === "done", "match finishes", 300_000);
  step(`match finished; winners: ${final.game!.winners.map((w) => final.game!.players[w].name).join(" & ")}`);

  const denied = await ack<{ error?: string }>(bob, "room:rematch");
  if (!denied.error) fail("a guest was allowed to start a rematch");
  const rem = await ack<{ error?: string }>(alice, "room:rematch");
  if (rem.error) fail(`rematch failed: ${rem.error}`);
  const again = await a.until((u) => u.game?.phase === "draft" && u.game.results.length === 0, "rematch starts a new draft");
  const seats = again.game!.players.map((p) => `${p.name}:${p.kind}`).join(",");
  if (seats !== "Alice:human,Bob:human,Zippy:ai") fail(`rematch seats changed: ${seats}`);
  step(`rematch started with the same seats (${seats})`);
  alice.close();
  bob.close();
  console.log("OK: stand-in flow works.");
  process.exit(0);
}

main().catch((e) => fail(String(e)));
