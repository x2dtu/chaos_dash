"use client";
import { useState } from "react";
import { emitAck, getSocket } from "../../../src/client/socket";
import { MAX_PLAYERS, MIN_PLAYERS } from "../../../src/game/match";
import { TRACKS } from "../../../src/game/tracks";
import type { LobbyView } from "../../../src/server/protocol";
import { PLAYER_COLORS } from "./ui";

export default function Lobby({ lobby }: { lobby: LobbyView }) {
  const [error, setError] = useState("");
  const socket = getSocket();
  const { settings, isHost } = lobby;
  const link = typeof window !== "undefined" ? `${window.location.origin}/room/${lobby.code}` : "";

  async function start() {
    const res = await emitAck("room:start");
    if (res.error) setError(res.error);
  }

  return (
    <main className="lobby">
      <h1 className="logo small">
        Chaos <span>Dash</span>
      </h1>
      <div className="card">
        <h2>
          Room <span className="code">{lobby.code}</span>
        </h2>
        <p className="muted">
          Share this code or link: <code>{link}</code> <CopyButton text={link} />
        </p>

        <h3>
          Players ({lobby.seats.length}/{MAX_PLAYERS})
        </h3>
        <ul className="seats">
          {lobby.seats.map((s, i) => (
            <li key={i} className={s.connected ? "" : "offline"}>
              <span className="seat-name">
                <span className="dot" style={{ background: PLAYER_COLORS[i % PLAYER_COLORS.length] }} />
                {s.kind === "ai" ? "🤖 " : "🧑 "}
                {s.name}
                {i === lobby.you && " (you)"}
                {s.isHost && <span className="tag">host</span>}
                {!s.connected && <span className="tag">offline</span>}
              </span>
              {isHost && !s.isHost && (
                <button className="link" onClick={() => socket.emit("room:removeSeat", i)}>
                  remove
                </button>
              )}
            </li>
          ))}
        </ul>
        {isHost && lobby.seats.length < MAX_PLAYERS && <button onClick={() => socket.emit("room:addAi")}>+ Add AI racer</button>}

        <h3>Track</h3>
        {isHost ? (
          <div className="row">
            {Object.values(TRACKS).map((t) => (
              <button key={t.id} className={settings.trackId === t.id ? "active" : ""} onClick={() => socket.emit("room:settings", { trackId: t.id })}>
                {t.name}
              </button>
            ))}
          </div>
        ) : (
          <p>
            {TRACKS[settings.trackId]?.name}, {settings.races} races. Waiting for the host to start…
          </p>
        )}
        <h3>Mode</h3>
        {isHost ? (
          <label className="check">
            <input type="checkbox" checked={!!settings.duo} onChange={(e) => socket.emit("room:settings", { duo: e.target.checked })} />
            👯 Tag Team: draft 4 racers each; every race you pick 2 and they run as one racer with both powers
          </label>
        ) : (
          <p>{settings.duo ? "👯 Tag Team mode: each racer combines two racers' powers." : "Classic: one racer per race."}</p>
        )}
        <h3>Pace</h3>
        {isHost ? (
          <label className="check">
            <input type="checkbox" checked={settings.slowAi !== false} onChange={(e) => socket.emit("room:settings", { slowAi: e.target.checked })} />
            🐢 Slow AI: AI players pause longer and moves animate slower so everyone can follow (you can change this mid-game)
          </label>
        ) : (
          <p>{settings.slowAi !== false ? "🐢 Slow AI is on." : "🐇 Slow AI is off."}</p>
        )}
        <p className="muted">3 or more players is the intended experience. Each player drafts {settings.duo ? 4 : 2} racers.</p>

        {isHost && (
          <button className="primary big" disabled={lobby.seats.length < MIN_PLAYERS} onClick={start}>
            {lobby.seats.length < MIN_PLAYERS ? `Need ${MIN_PLAYERS}+ players` : "Start the draft"}
          </button>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </main>
  );
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        // Fallback for plain-http origins (e.g. a LAN IP), where the Clipboard API is unavailable.
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (!ok) throw new Error("copy failed");
      }
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 1800);
  }

  return (
    <button
      className={`copy-btn ${state}`}
      onClick={copy}
      title={state === "copied" ? "Copied!" : state === "failed" ? "Couldn't copy" : "Copy link"}
      aria-label={state === "copied" ? "Copied" : "Copy link"}
    >
      {state === "copied" ? (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="9" width="12" height="12" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      )}
    </button>
  );
}
