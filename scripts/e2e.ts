// Smoke test against a running server: three "human" socket clients (driven by the AI) plus one AI seat
// play a full match. Asserts secret picks stay hidden, non-hosts can't start, and the match ends.
// Usage: npm start (in another terminal), then: npm run e2e [-- url] [--duo]   (--duo: Tag Team mode)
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

async function main() {
  const names = ["Alice", "Bob", "Cara"];
  const clients = names.map(() => io(url));
  const tokens = names.map(() => randomUUID());
  const { code } = await ack<{ code: string }>(clients[0], "room:create", { name: names[0], token: tokens[0] });
  console.log("room", code);
  for (let i = 0; i < clients.length; i++) await ack(clients[i], "room:join", { code, name: names[i], token: tokens[i] });
  clients[0].emit("room:addAi");
  // This tests the server logic, not the pacing; the UI test covers Slow AI.
  clients[0].emit("room:settings", { slowAi: false, duo: process.argv.includes("--duo") });

  const denied = await ack<{ error?: string }>(clients[1], "room:start");
  if (!denied.error) fail("a guest was allowed to start");

  let rejected = 0;
  let checkedHidden = 0;
  let lastI = -1;
  const done = new Promise<RoomUpdate>((resolve) => {
    clients.forEach((s, ci) => {
      let busy = false;
      let latest: RoomUpdate | null = null;
      let actedRev = -1;
      const tryAct = async () => {
        const g = latest?.game;
        if (!g || busy || g.phase === "done" || !g.acting.includes(g.you) || latest!.rev <= actedRev) return;
        busy = true;
        actedRev = latest!.rev;
        const action = chooseAction(g);
        if (action) {
          const res = await ack<{ error?: string; rev?: number }>(s, "game:action", action);
          // Updates older than our own action are stale; wait for one at least as new.
          if (res.rev) actedRev = res.rev - 1;
          if (res.error) {
            rejected++;
            console.warn(`  ${names[ci]}: action rejected: ${res.error}`);
          }
        }
        busy = false;
        void tryAct();
      };
      let last = Date.now();
      let lastU: RoomUpdate | null = null;
      setInterval(() => {
        if (Date.now() - last > 12_000 && lastU?.game) {
          const g = lastU.game;
          console.log(`  [watchdog ${names[ci]}] idle: phase=${g.phase} acting=${g.acting} you=${g.you} busy=${busy} latest=${!!latest} pending=${JSON.stringify(g.pending)?.slice(0, 200)}`);
          last = Date.now();
        }
      }, 3000).unref();
      s.on("room:update", (u: RoomUpdate) => {
        const g = u.game;
        if (!g) return;
        if (!latest || u.rev >= latest.rev) latest = u;
        last = Date.now();
        lastU = u;
        const raw = JSON.stringify(g);
        if (raw.includes('"rng"') || raw.includes('"seg"') || raw.includes('"script"')) fail("server-only state leaked to a client");
        if (g.phase === "pick") {
          g.picks.forEach((p, pi) => {
            if (pi !== g.you && p !== null && p !== "hidden") fail(`${names[ci]} saw player ${pi}'s secret pick`);
          });
          if (g.picks.some((p) => p === "hidden")) checkedHidden++;
        }
        if (ci === 0) {
          for (const l of g.log) if (l.i > lastI) {
            lastI = l.i;
            if (l.kind === "system") console.log("  ", l.text);
          }
        }
        if (g.phase === "done") return resolve(u);
        void tryAct();
      });
    });
  });

  const start = await ack<{ error?: string }>(clients[0], "room:start");
  if (start.error) fail(`start failed: ${start.error}`);

  const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("match did not finish in 6 minutes")), 6 * 60_000));
  const final = await Promise.race([done, timeout]);
  const g = final.game!;
  console.log(`\nfinal scores: ${g.players.map((p, i) => `${p.name} ${g.scores[i]}`).join(", ")}; winners: ${g.winners.map((w) => g.players[w].name).join(" & ")}`);
  if (g.results.length !== 2) fail(`expected 2 races, got ${g.results.length}`);
  if (!checkedHidden) fail("never observed a hidden pick (picks were not simultaneous?)");
  if (rejected) fail(`${rejected} actions rejected`);
  console.log(`OK: hidden picks verified in ${checkedHidden} updates, match finished.`);
  for (const c of clients) c.close();
  process.exit(0);
}

main().catch((e) => fail(String(e)));
