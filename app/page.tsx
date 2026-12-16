"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { emitAck, getName, getToken, setName } from "../src/client/socket";

export default function Home() {
  const router = useRouter();
  const [name, setNameState] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => setNameState(getName()), []);

  async function create() {
    setBusy(true);
    setName(name);
    const res = await emitAck<{ code?: string; error?: string }>("room:create", { name, token: getToken() });
    setBusy(false);
    if (res.error || !res.code) return setError(res.error ?? "Couldn't create a room.");
    router.push(`/room/${res.code}`);
  }

  function join() {
    const c = code.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(c)) return setError("Room codes are 4 letters.");
    setName(name);
    router.push(`/room/${c}`);
  }

  return (
    <main className="home">
      <h1 className="logo">
        Chaos <span>Dash</span>
      </h1>
      <p className="tagline">
        Draft a team of racers with wild powers, send one into each race, and watch the powers chain into each other.
        Finish 1st or 2nd, grab stars, and outscore everyone over two races.
      </p>
      <div className="card home-card">
        <label>
          Your name
          <input value={name} maxLength={20} onChange={(e) => setNameState(e.target.value)} placeholder="Speedy" />
        </label>
        <button className="primary" disabled={busy || !name.trim()} onClick={create}>
          Create a room
        </button>
        <div className="divider">or join one</div>
        <div className="row">
          <input
            value={code}
            maxLength={4}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="CODE"
            className="code-input"
            onKeyDown={(e) => e.key === "Enter" && join()}
          />
          <button disabled={!name.trim()} onClick={join}>
            Join
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </div>
      <details className="card rules">
        <summary>How to play</summary>
        <ul>
          <li><b>Draft:</b> twice as many racers as players are revealed. After a dice roll-off, everyone drafts 2 in snake order.</li>
          <li><b>Each race:</b> everyone secretly picks one unused racer. Picks are revealed together and all racers start on Start.</li>
          <li><b>Your turn:</b> roll a d6 and move that far (your <i>main move</i>). Powers trigger constantly: on rolls, moves, passes, stops and other powers.</li>
          <li><b>Track:</b> ⭐ stars give 1 point for stopping on them, ➡ arrows move you again, 🪨 rocks trip you (skip your next main move).</li>
          <li><b>Scoring:</b> race 1 pays 4 / 2 for 1st / 2nd, race 2 pays 6 / 3. The race ends the moment someone takes 2nd.</li>
          <li>Most points after 2 races wins. Ties celebrate together.</li>
        </ul>
      </details>
    </main>
  );
}
