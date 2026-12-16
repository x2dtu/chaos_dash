import type { Server, Socket } from "socket.io";
import { answerPending, chooseAction } from "../game/ai";
import { actingPlayers, applyAction, clampSettings, createMatch, MAX_PLAYERS, MIN_PLAYERS, viewFor } from "../game/match";
import { calloutMs, introMs, isRepeatCallout } from "../game/pacing";
import { smartAnswer } from "../game/smart";
import type { Action, MatchSettings, MatchState } from "../game/types";
import type { LobbyView, RoomUpdate } from "./protocol";

interface Seat {
  kind: "human" | "ai";
  name: string;
  /** Secret per-browser-tab session id for humans; never sent to other clients. */
  token?: string;
  /** A human seat temporarily played by the AI (the player disconnected). Cleared when they rejoin. */
  standIn?: boolean;
}

interface Room {
  code: string;
  hostToken: string;
  seats: Seat[];
  settings: MatchSettings;
  game: MatchState | null;
  /** Seat order snapshot used by the running game. */
  gameSeats: Seat[];
  aiTimer: NodeJS.Timeout | null;
  afkTimer: NodeJS.Timeout | null;
  afkKey: string;
  afkDeadline: number | null;
  logSeen: number;
  rev: number;
  lastActive: number;
}

const AI_NAMES = ["Zippy", "Turbo", "Noodle", "Rocket", "Pebble", "Gizmo", "Sprout"];
/** AI pacing: a base delay plus time for clients to animate the log entries the last action produced. */
const PACE = {
  normal: { base: 800, perEntry: 320, max: 10000, other: 600 },
  // "Slow AI" (room default): extra pause before each AI decision and time for the slower client playback.
  slow: { base: 1600, perEntry: 700, max: 25000, other: 1200 },
};
/** A human who doesn't answer in time gets the AI's choice. */
const AFK_MS = 60_000;
const ROOM_TTL_MS = 60 * 60 * 1000;
// Caps so a public deployment can't be filled up with junk rooms.
const MAX_ROOMS = 300;
const MAX_ROOMS_PER_CONNECTION = 5;

const rooms = new Map<string, Room>();

function cleanName(raw: unknown): string {
  const s = typeof raw === "string" ? raw.replace(/[^\p{L}\p{N} _'.-]/gu, "").trim().slice(0, 20) : "";
  return s || "Player";
}
const validToken = (t: unknown): t is string => typeof t === "string" && /^[A-Za-z0-9-]{16,64}$/.test(t);
const validCode = (c: unknown): c is string => typeof c === "string" && /^[A-Z]{4}$/.test(c);

function newCode(): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  for (;;) {
    let c = "";
    for (let i = 0; i < 4; i++) c += letters[Math.floor(Math.random() * letters.length)];
    if (!rooms.has(c)) return c;
  }
}

function aiName(room: Room): string {
  const used = new Set(room.seats.map((s) => s.name));
  return AI_NAMES.find((n) => !used.has(n)) ?? `Bot ${room.seats.length + 1}`;
}

function validAction(a: unknown): a is Action {
  if (!a || typeof a !== "object") return false;
  const x = a as Record<string, unknown>;
  const str = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 64;
  switch (x.type) {
    case "draft":
      return str(x.racer);
    case "pick":
      return Array.isArray(x.racers) && x.racers.length >= 1 && x.racers.length <= 2 && x.racers.every(str);
    case "answer":
      return str(x.option);
    case "ready":
      return true;
    default:
      return false;
  }
}

const running = (g: MatchState | null) => !!g && g.phase !== "done";

export function registerRooms(io: Server) {
  const roomSockets = (code: string) => io.in(code).fetchSockets();

  async function broadcast(room: Room, changed = true) {
    if (changed) room.rev++;
    room.lastActive = Date.now();
    schedule(room);
    const sockets = await roomSockets(room.code);
    const connected = new Set(sockets.map((s) => s.data.token as string));
    for (const s of sockets) {
      const token = s.data.token as string;
      const seatIdx = room.seats.findIndex((x) => x.token === token);
      const gameIdx = room.gameSeats.findIndex((x) => x.token === token);
      const lobby: LobbyView = {
        code: room.code,
        seats: room.seats.map((x) => ({
          kind: x.kind,
          name: x.name,
          connected: x.kind === "ai" || (!!x.token && connected.has(x.token)),
          isHost: x.token === room.hostToken,
        })),
        settings: room.settings,
        you: seatIdx,
        isHost: token === room.hostToken,
      };
      const update: RoomUpdate = {
        lobby,
        game: room.game ? viewFor(room.game, gameIdx) : null,
        afkDeadline: room.afkDeadline ? Math.max(0, room.afkDeadline - Date.now()) : null,
        rev: room.rev,
      };
      s.emit("room:update", update);
    }
  }

  function clearTimers(room: Room) {
    if (room.aiTimer) clearTimeout(room.aiTimer);
    if (room.afkTimer) clearTimeout(room.afkTimer);
    room.aiTimer = room.afkTimer = null;
    room.afkKey = "";
    room.afkDeadline = null;
  }

  /** Let AI seats act, and start an AFK timer for humans who owe a choice. */
  function schedule(room: Room) {
    const g = room.game;
    if (!g || !running(g)) return clearTimers(room);
    const acting = actingPlayers(g);
    const ai = acting.find((p) => g.players[p].kind === "ai");
    if (ai !== undefined && !room.aiTimer) {
      const slow = room.settings.slowAi !== false;
      const pace = slow ? PACE.slow : PACE.normal;
      // Wait for clients to play back what the last action produced; power callouts take longer (same rules as Game.tsx).
      let playback = 0;
      for (let k = Math.max(0, room.logSeen); k < g.log.length; k++) {
        playback += g.log[k].power ? calloutMs(slow, isRepeatCallout(g.log, k)) : pace.perEntry;
        if (g.log[k].intro) playback += introMs(g.players.length, slow); // clients show the lineup intro first
      }
      const delay = g.phase === "race" ? Math.min(pace.max, pace.base + playback) : pace.other;
      room.aiTimer = setTimeout(() => {
        room.aiTimer = null;
        if (room.game !== g) return;
        const now = actingPlayers(g).find((p) => g.players[p].kind === "ai");
        if (now === undefined) return;
        room.logSeen = g.log.length;
        // In-race choices use the look-ahead AI; everything else (draft, picks) the heuristic.
        const smart = smartAnswer(g, now);
        const action: Action | null = smart ? { type: "answer", option: smart } : chooseAction(viewFor(g, now));
        const err = action ? applyAction(g, now, action) : "AI had no move";
        if (err) console.error(`[room ${room.code}] AI error: ${err}`);
        void broadcast(room);
      }, delay);
    }
    // AFK: key on who is acting and on what, so a new question restarts the clock.
    const human = acting.find((p) => g.players[p].kind === "human");
    const key = human === undefined ? "" : `${g.phase}|${human}|${g.log.length}|${g.pending?.tag ?? ""}|${g.draft.pickIdx}`;
    if (key !== room.afkKey) {
      if (room.afkTimer) clearTimeout(room.afkTimer);
      room.afkTimer = null;
      room.afkDeadline = null;
      room.afkKey = key;
      if (human !== undefined) {
        room.afkDeadline = Date.now() + AFK_MS;
        room.afkTimer = setTimeout(() => {
          room.afkTimer = null;
          room.afkKey = "";
          room.afkDeadline = null;
          if (room.game !== g || !actingPlayers(g).includes(human)) return;
          const v = viewFor(g, human);
          const smart = smartAnswer(g, human);
          const action: Action | null = smart
            ? { type: "answer", option: smart }
            : g.phase === "race" && g.pending
              ? { type: "answer", option: answerPending(v) }
              : chooseAction(v);
          if (action) {
            room.logSeen = g.log.length;
            const err = applyAction(g, human, action);
            if (err) console.error(`[room ${room.code}] AFK default error: ${err}`);
          }
          void broadcast(room);
        }, AFK_MS);
      }
    }
  }

  setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      if (now - room.lastActive > ROOM_TTL_MS) {
        clearTimers(room);
        rooms.delete(code);
      }
    }
  }, 5 * 60 * 1000).unref();

  io.on("connection", (socket: Socket) => {
    const reply = (ack: unknown, payload: object) => {
      if (typeof ack === "function") ack(payload);
    };
    const current = (): Room | null => {
      const code = socket.data.code as string | undefined;
      return code ? (rooms.get(code) ?? null) : null;
    };
    const isHost = (room: Room) => socket.data.token === room.hostToken;

    socket.on("room:create", (msg: { name?: unknown; token?: unknown }, ack) => {
      if (!validToken(msg?.token)) return reply(ack, { error: "Bad session." });
      const created = (socket.data.roomsCreated as number | undefined) ?? 0;
      if (created >= MAX_ROOMS_PER_CONNECTION) return reply(ack, { error: "You've created too many rooms. Reload to try again." });
      if (rooms.size >= MAX_ROOMS) return reply(ack, { error: "The server is full right now. Try again later." });
      socket.data.roomsCreated = created + 1;
      const code = newCode();
      rooms.set(code, {
        code,
        hostToken: msg.token,
        seats: [{ kind: "human", name: cleanName(msg.name), token: msg.token }],
        settings: clampSettings({}),
        game: null,
        gameSeats: [],
        aiTimer: null,
        afkTimer: null,
        afkKey: "",
        afkDeadline: null,
        logSeen: 0,
        rev: 0,
        lastActive: Date.now(),
      });
      reply(ack, { code });
    });

    socket.on("room:join", async (msg: { code?: unknown; name?: unknown; token?: unknown }, ack) => {
      const code = typeof msg?.code === "string" ? msg.code.toUpperCase() : "";
      if (!validCode(code) || !validToken(msg?.token)) return reply(ack, { error: "Bad room code." });
      const room = rooms.get(code);
      if (!room) return reply(ack, { error: "That room doesn't exist (it may have expired)." });
      const token = msg.token;
      const existing = room.seats.find((s) => s.token === token);
      const inGame = room.gameSeats.some((s) => s.token === token);
      if (!existing && !inGame) {
        if (running(room.game)) {
          // Mid-game: join as a spectator only.
        } else if (room.seats.length >= MAX_PLAYERS) {
          return reply(ack, { error: "Room is full." });
        } else {
          room.seats.push({ kind: "human", name: cleanName(msg.name), token });
        }
      }
      // A player whose seat an AI was filling in for takes it back.
      const gi = room.gameSeats.findIndex((s) => s.token === token && s.standIn);
      if (gi >= 0 && room.game) {
        room.gameSeats[gi].standIn = false;
        room.game.players[gi].kind = "human";
      }
      if (socket.data.code && socket.data.code !== code) await socket.leave(socket.data.code);
      socket.data.code = code;
      socket.data.token = token;
      await socket.join(code);
      reply(ack, { ok: true });
      void broadcast(room);
    });

    // Host: let the AI play for a disconnected player until they come back.
    socket.on("room:standIn", async (seat: unknown) => {
      const room = current();
      if (!room || !isHost(room) || !room.game || !running(room.game) || !Number.isInteger(seat)) return;
      const idx = seat as number;
      const s = room.gameSeats[idx];
      if (!s || s.kind !== "human" || s.standIn || s.token === room.hostToken) return;
      const online = new Set((await roomSockets(room.code)).map((x) => x.data.token as string));
      if (s.token && online.has(s.token)) return; // only for players who are actually gone
      s.standIn = true;
      room.game.players[idx].kind = "ai";
      void broadcast(room);
    });

    socket.on("room:addAi", () => {
      const room = current();
      if (!room || !isHost(room) || room.seats.length >= MAX_PLAYERS || running(room.game)) return;
      room.seats.push({ kind: "ai", name: aiName(room) });
      void broadcast(room);
    });

    socket.on("room:removeSeat", (seat: unknown) => {
      const room = current();
      if (!room || !isHost(room) || !Number.isInteger(seat) || running(room.game)) return;
      const s = room.seats[seat as number];
      if (!s || s.token === room.hostToken) return;
      room.seats.splice(seat as number, 1);
      void broadcast(room);
    });

    socket.on("room:settings", (settings: unknown) => {
      const room = current();
      if (!room || !isHost(room) || !settings || typeof settings !== "object") return;
      const next = clampSettings({ ...room.settings, ...(settings as Partial<MatchSettings>) });
      // Mid-game only the pace can change.
      room.settings = running(room.game) ? { ...room.settings, slowAi: next.slowAi } : next;
      void broadcast(room);
    });

    function startGame(room: Room, seats: Seat[]) {
      clearTimers(room);
      room.gameSeats = seats.map((s) => ({ ...s }));
      const seed = Math.floor(Math.random() * 2 ** 32);
      room.game = createMatch(
        room.gameSeats.map((s) => ({ name: s.name, kind: s.kind === "human" && !s.standIn ? "human" : "ai" })),
        room.settings,
        seed,
      );
      room.logSeen = 0;
      void broadcast(room);
    }

    socket.on("room:start", (_: unknown, ack) => {
      const room = current();
      if (!room || !isHost(room)) return reply(ack, { error: "Only the host can start." });
      if (room.seats.length < MIN_PLAYERS) return reply(ack, { error: `Need at least ${MIN_PLAYERS} players.` });
      if (running(room.game)) return reply(ack, { error: "A game is already running." });
      reply(ack, { ok: true });
      startGame(
        room,
        room.seats.map((s) => ({ ...s, standIn: false })),
      );
    });

    // Host: play again right away with the same seats. Players still away keep their AI stand-in.
    socket.on("room:rematch", async (_: unknown, ack) => {
      const room = current();
      if (!room || !isHost(room)) return reply(ack, { error: "Only the host can start a rematch." });
      if (!room.game || room.game.phase !== "done") return reply(ack, { error: "The game isn't over yet." });
      const online = new Set((await roomSockets(room.code)).map((x) => x.data.token as string));
      reply(ack, { ok: true });
      startGame(
        room,
        room.gameSeats.map((s) => ({ ...s, standIn: !!s.standIn && !!s.token && !online.has(s.token) })),
      );
    });

    socket.on("room:abort", () => {
      const room = current();
      if (!room || !isHost(room) || !room.game) return;
      clearTimers(room);
      room.game = null;
      room.gameSeats = [];
      void broadcast(room);
    });

    socket.on("game:action", (action: unknown, ack) => {
      const room = current();
      if (!room?.game) return reply(ack, { error: "No game running." });
      const idx = room.gameSeats.findIndex((s) => s.kind === "human" && s.token === socket.data.token);
      if (idx < 0) return reply(ack, { error: "You're spectating this game." });
      if (!validAction(action)) return reply(ack, { error: "Bad action." });
      room.logSeen = room.game.log.length;
      const err = applyAction(room.game, idx, action);
      if (err) return reply(ack, { error: err });
      room.rev++;
      reply(ack, { ok: true, rev: room.rev });
      void broadcast(room, false);
    });

    socket.on("disconnect", () => {
      const room = current();
      if (room) void broadcast(room, false);
    });
  });
}
