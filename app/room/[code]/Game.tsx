"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { emitAck, getSocket } from "../../../src/client/socket";
import { RACERS } from "../../../src/game/racers";
import { FEATURES } from "../../../src/game/tracks/features";
import { getTrack, layoutTrack, rotateLayout, type TrackLayout } from "../../../src/game/tracks";
import { computeHints, type Hints } from "../../../src/game/hints";
import { calloutMs, introMs, introStaggerMs, isRepeatCallout } from "../../../src/game/pacing";
import { racerName } from "../../../src/game/names";

const possessive = (n: string) => (n.endsWith("s") ? `${n}'` : `${n}'s`);
import type { Action, LogEntry, MatchView, RaceState, RacerState } from "../../../src/game/types";
import type { RoomUpdate } from "../../../src/server/protocol";
import { Die, playerColor, RacerCard, RacerIcon, racerTitle, Token } from "./ui";

async function act(action: Action): Promise<string | null> {
  const res = await emitAck("game:action", action);
  return res.error ?? null;
}

/** Live content width of an element (0 until mounted). */
function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/**
 * How to draw the board in the space available:
 * - "wide": the loop as designed, dice/prompt inside it
 * - "wide-dock": the loop with smaller cells, dice/prompt below it
 * - "tall": the loop rotated upright (phones), dice/prompt docked to the bottom of the screen
 */
function boardFit(base: TrackLayout, avail: number) {
  const fit = (cols: number, gap: number, pad: number) => Math.floor((avail - pad - gap * (cols - 1)) / cols);
  const wide = avail ? fit(base.w, 4, 20) : 62;
  if (wide >= 54) return { mode: "wide" as const, cellW: Math.min(62, wide), cellH: Math.min(62, wide) };
  if (wide >= 40) return { mode: "wide-dock" as const, cellW: wide, cellH: wide };
  return { mode: "tall" as const, cellW: Math.min(62, fit(base.h, 3, 12)), cellH: 52 };
}

const ordinal = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

export default function Game({ update }: { update: RoomUpdate }) {
  const g = update.game!;
  const [error, setError] = useState("");
  const send = async (a: Action) => setError((await act(a)) ?? "");
  const spectator = g.you < 0;
  const slow = update.lobby.settings.slowAi !== false;
  // Lineup intro: playback pauses on a race's opening entry until its intro has played (or been skipped).
  // Intros already in the log when this screen opened (joining mid-race, refresh) don't replay.
  const [introsDone, setIntrosDone] = useState<Set<number>>(() => new Set(g.log.filter((l) => l.intro).map((l) => l.i)));
  const pendingIntro = g.log.find((l) => l.intro && !introsDone.has(l.i)) ?? null;
  const pb = usePlayback(g.log, slow, pendingIntro?.i ?? null);
  const showIntro = !!pendingIntro && pb.shown >= pendingIntro.i && !!g.race && (g.phase === "race" || g.phase === "results");

  return (
    <main className="game">
      <header className="topbar">
        <h1 className="logo small">
          Chaos <span>Dash</span>
        </h1>
        <span className="phase-label">
          {g.phase === "draft" && "Draft"}
          {g.phase === "pick" && `Race ${g.results.length + 1}: secret pick`}
          {(g.phase === "race" || g.phase === "results") && `Race ${(g.race?.index ?? 0) + 1} of ${g.settings.races} · ${getTrack(g.settings.trackId).name}`}
          {g.phase === "done" && "Final results"}
        </span>
        {spectator && <span className="tag dim">spectating</span>}
        <PaceToggle slow={slow} isHost={update.lobby.isHost} />
        {update.lobby.isHost && g.phase !== "done" && (
          <button className="link" onClick={() => confirm("Abandon this game for everyone?") && getSocket().emit("room:abort")}>
            abandon game
          </button>
        )}
      </header>
      <Scoreboard g={g} shown={pb.shown} lobby={update.lobby} />
      {error && <p className="error">{error}</p>}
      {g.phase === "draft" && <Draft g={g} send={send} />}
      {g.phase === "pick" && <Pick g={g} send={send} />}
      {(g.phase === "race" || g.phase === "results") && <Race g={g} send={send} afk={update.afkDeadline ?? null} pb={pb} slow={slow} />}
      {g.phase === "done" && <Done g={g} isHost={update.lobby.isHost} />}
      {showIntro && pendingIntro && (
        <RaceIntro key={pendingIntro.i} g={g} slow={slow} onDone={() => setIntrosDone((d) => new Set(d).add(pendingIntro.i))} />
      )}
    </main>
  );
}

function PaceToggle({ slow, isHost }: { slow: boolean; isHost: boolean }) {
  const label = slow ? "🐢 Slow AI: on" : "🐇 Slow AI: off";
  if (!isHost) return <span className="tag dim" title="The host can change the pace">{label}</span>;
  return (
    <button
      className={`pace ${slow ? "active" : ""}`}
      aria-pressed={slow}
      title="Slow AI: AI players pause longer and moves animate slower so everyone can follow"
      onClick={() => getSocket().emit("room:settings", { slowAi: !slow })}
    >
      {label}
    </button>
  );
}

/** A player's racers on the track, in their turn order (two with an extra racer). */
function tokensOf(race: RaceState, p: number): RacerState[] {
  return Object.values(race.racers)
    .filter((r) => r.owner === p)
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

function Scoreboard({ g, shown, lobby }: { g: MatchView; shown: number; lobby: RoomUpdate["lobby"] }) {
  // Scores catch up as log entries play, so the board never spoils what's about to happen.
  const unplayed = g.players.map((_, i) => g.log.filter((l) => l.i > shown && l.points?.player === i).reduce((a, l) => a + l.points!.n, 0));
  const lastShown = [...g.log].reverse().find((l) => l.i <= shown);
  const flash = lastShown?.points;
  return (
    <div className="scoreboard">
      {g.players.map((p, i) => {
        const mine = g.race && (g.phase === "race" || g.phase === "results") ? tokensOf(g.race, i) : [];
        const seat = lobby.seats[i];
        const human = seat?.kind === "human";
        const standIn = human && p.kind === "ai";
        const offline = human && !seat.connected && !standIn;
        return (
          <div key={i} className={`score ${g.acting.includes(i) ? "acting" : ""} ${g.winners.includes(i) ? "winner" : ""}`} style={{ borderColor: playerColor(i) }}>
            <span className="dot" style={{ background: playerColor(i) }} />
            <span className="pname">
              {p.kind === "ai" ? "🤖" : "🧑"} {p.name}
              {i === g.you && " (you)"}
            </span>
            {mine.map((racer) => (
              <span key={racer.id} className="inline-icon" title={racerTitle(racer.id, racer.extra, racer.partner, racer.gained)}>
                <RacerIcon id={racer.id} />
                {racer.partner && <RacerIcon id={racer.partner} />}
              </span>
            ))}
            <b className="pts">{g.scores[i] - unplayed[i]}</b>
            {flash && flash.player === i && (
              <span key={lastShown!.i} className={`pts-flash ${flash.n < 0 ? "neg" : ""}`}>
                {flash.n > 0 ? "+" : ""}
                {flash.n}
              </span>
            )}
            {g.acting.includes(i) && <span className="thinking">⏳</span>}
            {standIn && (
              <span className="tag dim" title={`${p.name} is offline; an AI is playing for them until they come back`}>
                AI filling in
              </span>
            )}
            {offline && <span className="tag dim">offline</span>}
            {offline && lobby.isHost && g.phase !== "done" && !seat.isHost && (
              <button className="link stand-in" title={`Let an AI play for ${p.name} until they come back`} onClick={() => getSocket().emit("room:standIn", i)}>
                🤖 Let AI play
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---------- draft ----------

function Rolloff({ g, rounds, label }: { g: MatchView; rounds: number[][]; label: string }) {
  if (!rounds.length) return null;
  return (
    <div className="rolloff">
      <span className="muted">{label}</span>
      {rounds.map((row, k) => (
        <div key={k} className="rolloff-row">
          {k > 0 && <span className="muted">tie! reroll:</span>}
          {row.map((v, p) =>
            v ? (
              <span key={p} className="rolloff-die" style={{ borderColor: playerColor(p) }} title={g.players[p].name}>
                <Die face={v} size={28} /> {g.players[p].name}
              </span>
            ) : null,
          )}
        </div>
      ))}
    </div>
  );
}

function Draft({ g, send }: { g: MatchView; send: (a: Action) => void }) {
  const owner = (id: string) => g.draft.hands.findIndex((h) => h.includes(id));
  const current = g.draft.order[g.draft.pickIdx];
  const myTurn = current === g.you;
  return (
    <section className="panel">
      <Rolloff g={g} rounds={g.draft.rolloff} label="Roll-off for first pick:" />
      <div className="snake">
        <span className="muted">Snake order:</span>
        {g.draft.order.map((p, k) => (
          <span key={k} className={`snake-chip ${k === g.draft.pickIdx ? "now" : k < g.draft.pickIdx ? "done" : ""}`} style={{ borderColor: playerColor(p) }}>
            {g.players[p].name}
          </span>
        ))}
      </div>
      <h2>{myTurn ? "Your pick! Choose a racer." : `${g.players[current]?.name} is drafting…`}</h2>
      <div className="cards">
        {g.draft.revealed.map((id) => {
          const o = owner(id);
          return (
            <RacerCard
              key={id}
              id={id}
              owner={o >= 0 ? o : null}
              dim={o >= 0}
              note={o >= 0 ? `Drafted by ${g.players[o].name}` : undefined}
              onClick={myTurn && o < 0 ? () => send({ type: "draft", racer: id }) : undefined}
            />
          );
        })}
      </div>
    </section>
  );
}

// ---------- secret pick ----------

function Pick({ g, send }: { g: MatchView; send: (a: Action) => void }) {
  const me = g.you;
  const mine = me >= 0 ? g.draft.hands[me] : [];
  const myPick = me >= 0 && Array.isArray(g.picks[me]) ? (g.picks[me] as string[]) : null;
  const want = g.settings.duo ? 2 : 1;
  // Tag Team: choose two cards, then lock them in. Selection stays local until sent.
  const [chosen, setChosen] = useState<string[]>([]);
  const toggle = (id: string) => {
    if (want === 1) return send({ type: "pick", racers: [id] });
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length < want ? [...c, id] : [c[1], id]));
  };
  const heading =
    me < 0
      ? "Players are picking racers…"
      : myPick
        ? "Locked in. Waiting for the others…"
        : want === 1
          ? `Pick your racer for race ${g.results.length + 1}`
          : `Pick 2 racers to combine for race ${g.results.length + 1}`;
  return (
    <section className="panel">
      <h2>{heading}</h2>
      <p className="muted">
        Picks are secret until everyone has chosen.
        {want === 2 && " Your two racers run as one token with both powers."}
      </p>
      <div className="cards">
        {mine.map((id) => {
          const used = g.used[me].includes(id);
          const picked = myPick?.includes(id) ?? false;
          const sel = picked || chosen.includes(id);
          return (
            <RacerCard
              key={id}
              id={id}
              owner={me}
              dim={used}
              selected={sel}
              note={used ? "Already raced" : picked ? "Your pick" : sel ? "Selected" : undefined}
              onClick={!myPick && !used ? () => toggle(id) : undefined}
            />
          );
        })}
      </div>
      {want === 2 && !myPick && me >= 0 && (
        <div className="row lock-in">
          <button className="primary big" disabled={chosen.length !== 2} onClick={() => send({ type: "pick", racers: chosen })}>
            {chosen.length === 2 ? `Lock in ${racerName(chosen[0], chosen[1])}` : `Select ${2 - chosen.length} more`}
          </button>
        </div>
      )}
      <div className="pick-status">
        {g.players.map((p, i) => (
          <span key={i} className="snake-chip" style={{ borderColor: playerColor(i) }}>
            {p.name}: {g.picks[i] ? "✓ chosen" : "choosing…"}
          </span>
        ))}
      </div>
      <h3>Everyone&apos;s teams</h3>
      <Teams g={g} />
      {g.results.map((r) => (
        <ResultTable key={r.index} g={g} index={r.index} />
      ))}
    </section>
  );
}

function Teams({ g }: { g: MatchView }) {
  return (
    <div className="teams">
      {g.players.map((p, i) => (
        <div key={i} className="team" style={{ borderColor: playerColor(i) }}>
          <b>{p.name}</b>
          {g.draft.hands[i].map((id) => (
            <span key={id} className={g.used[i].includes(id) ? "used" : ""} title={racerTitle(id)}>
              <RacerIcon id={id} /> {RACERS[id].name}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

function ResultTable({ g, index }: { g: MatchView; index: number }) {
  const r = g.results[index];
  if (!r) return null;
  return (
    <div className="result">
      <h3>Race {index + 1} results</h3>
      {r.cancelled && <p className="muted">😭 The race was called off: no more places were awarded.</p>}
      <ol>
        {r.places.map((pl) => (
          <li key={pl.racer}>
            <Token id={pl.racer} partner={pl.partner} owner={pl.owner} small /> {racerName(pl.racer, pl.partner)} ({g.players[pl.owner].name}){" "}
            <span className="muted">{pl.place ? ordinal(pl.place) : pl.out ? "knocked out" : `space ${pl.pos}`}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ---------- race ----------

const DELAYS: Record<string, number> = { turn: 300, die: 650, move: 480, power: 520, track: 450, points: 350, system: 450 };

/** Plays new log entries one at a time so chains are readable. Returns the index of the last entry shown. */
/** `stopAt`: don't play past this log entry (used to hold on a race's opening while its intro plays). */
function usePlayback(log: LogEntry[], slow: boolean, stopAt: number | null = null) {
  const latest = log.length ? log[log.length - 1].i : -1;
  const [shown, setShown] = useState(latest);
  const latestRef = useRef(latest);
  latestRef.current = latest;
  // When the entry currently on screen appeared: each entry stays up for its own dwell time from then.
  const shownAt = useRef(Date.now());
  useEffect(() => {
    shownAt.current = Date.now();
  }, [shown]);
  useEffect(() => {
    if (shown >= latest) {
      if (shown > latest) setShown(latest); // the log was rewound (replayed segment)
      return;
    }
    if (stopAt !== null && shown >= stopAt) return;
    const backlog = latest - shown;
    if (backlog > 40) {
      setShown(Math.min(latest - 12, stopAt ?? Infinity));
      return;
    }
    const k = log.findIndex((l) => l.i === shown);
    const cur = k >= 0 ? log[k] : undefined;
    // Power callouts stay up longer so people can read them (much longer in slow mode); repeats are quicker.
    const isPower = !!cur?.power;
    const repeat = isPower && isRepeatCallout(log, k);
    const dwell = !cur ? 0 : isPower ? calloutMs(slow, repeat) : (DELAYS[cur.kind] ?? 400) * (slow ? 1.5 : 1);
    // Catch up faster on a big backlog, but never flash a callout by too quickly.
    const target = backlog > 10 ? Math.max(dwell * 0.4, isPower ? calloutMs(slow, repeat) * 0.6 : 0) : dwell;
    const wait = Math.max(0, target - (Date.now() - shownAt.current));
    const t = setTimeout(() => setShown((s) => Math.min(latestRef.current, s + 1)), wait);
    return () => clearTimeout(t);
  }, [shown, latest, log, slow, stopAt]);
  return { shown, caughtUp: shown >= latest, skip: () => setShown(latest) };
}
type Playback = ReturnType<typeof usePlayback>;

function Race({ g, send, afk, pb, slow }: { g: MatchView; send: (a: Action) => void; afk: number | null; pb: Playback; slow: boolean }) {
  const race = g.race!;
  const track = getTrack(g.settings.trackId);
  const wrapRef = useRef<HTMLElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const base = useMemo(() => layoutTrack(track), [track]);
  const { mode, cellW, cellH } = boardFit(base, useWidth(wrapRef));
  const portrait = mode === "tall";
  const layout = useMemo(() => (portrait ? rotateLayout(base) : base), [base, portrait]);
  // Touch screens have no hover tooltips, so tapping a space shows its details.
  const [info, setInfo] = useState<{ i: number; text: string } | null>(null);
  const { shown, caughtUp, skip } = pb;
  const visible = g.log.filter((l) => l.i <= shown);
  const raceLog = visible.filter((l) => l.race === race.index);

  // Positions to draw: the last snapshot shown, or live state when caught up.
  const snapEntry = [...raceLog].reverse().find((l) => l.snap);
  const live = !snapEntry || caughtUp;
  const posOf = (id: string): number | null => {
    if (live) {
      const r = race.racers[id];
      return r.status === "track" ? r.pos : r.status === "finished" ? track.length : null;
    }
    return snapEntry!.snap!.pos[id] ?? null;
  };
  const trippedOf = (id: string) => (live ? race.racers[id].tripped && race.racers[id].status === "track" : snapEntry!.snap!.tripped.includes(id));

  const hints = useMemo(
    () => (live ? computeHints(g) : computeHints(g, snapEntry!.snap!.pos, snapEntry!.snap!.tripped)),
    [g, live, snapEntry],
  );
  const diceEntry = [...raceLog].reverse().find((l) => l.dice?.length);
  // What just happened, as far as playback has reached (also in the log panel).
  const feed = raceLog.slice(-3);
  const currentEntry = raceLog[raceLog.length - 1];
  const currentRepeat = raceLog.length > 0 && isRepeatCallout(raceLog, raceLog.length - 1);
  // Whose turn is on screen: follows playback, not live state.
  // Before the first turn header has played (race setup: "before my race" powers), nobody's turn is shown.
  const lastTurnShown = [...raceLog].reverse().find((l) => l.turnOf)?.turnOf ?? null;
  const shownTurn = caughtUp ? race.current : lastTurnShown;

  const racers = race.order.flatMap((p) => tokensOf(race, p));
  const byCell = new Map<number, string[]>();
  for (const r of racers) {
    const p = posOf(r.id);
    if (p === null) continue;
    byCell.set(p, [...(byCell.get(p) ?? []), r.id]);
  }

  const interior = mode === "wide" && layout.h >= 3 && layout.w >= 3;
  const tap = (i: number, text: string) => setInfo((cur) => (cur?.i === i ? null : { i, text }));
  const center = (
    <Center g={g} race={race} turnOf={shownTurn} dice={diceEntry} feed={feed} current={currentEntry} repeat={currentRepeat} slow={slow} caughtUp={caughtUp} skip={skip} send={send} afk={afk} hints={hints} compact={portrait} />
  );
  const infoBar = info && (
    <div className="tap-info" onClick={() => setInfo(null)}>
      <span>{info.text}</span>
      <button className="link" aria-label="Close">✕</button>
    </div>
  );

  return (
    <div className="race-layout">
      <section className={`board-wrap ${mode}`} ref={wrapRef}>
        <div
          className="board"
          ref={boardRef}
          style={{ gridTemplateColumns: `repeat(${layout.w}, ${cellW}px)`, gridTemplateRows: `repeat(${layout.h}, ${cellH}px)` }}
        >
          <Tubes boardRef={boardRef} track={track} />
          {layout.cells.map((c, i) => {
            const feats = track.spaces[i] ?? {};
            const ids = byCell.get(i) ?? [];
            const label = i === 0 ? "Start" : Object.entries(feats).map(([k, v]) => FEATURES[k]?.label(v)).filter(Boolean).join(", ");
            const icon = Object.entries(feats)
              .map(([k, v]) => (k === "arrow" ? arrowIcon(layout, i, Number(v)) : k === "whirl" ? `🌀→${v}` : FEATURES[k]?.icon))
              .filter(Boolean)
              .join("");
            const cls = ["cell", feats.star ? "star" : "", feats.arrow ? (Number(feats.arrow) > 0 ? "arrow-f" : "arrow-b") : "", feats.trip ? "trip" : "", feats.whirl !== undefined ? "whirl" : "", i === 0 ? "start" : ""].join(" ");
            const marks = hints.marks[i] ?? [];
            const title = [`Space ${i}${label ? `: ${label}` : ""}`, ...marks.map((m) => `${m.icon} ${m.label}`)].join("\n");
            const tapText = [title, ...ids.map((id) => tokenTitle(g, race, id).split("\n").join(" · "))].join("\n");
            return (
              <div
                key={i}
                data-space={i}
                className={`${cls} ${marks.length ? "marked" : ""} ${info?.i === i ? "selected" : ""}`}
                style={{ gridColumn: c.x + 1, gridRow: c.y + 1 }}
                title={title}
                onClick={() => tap(i, tapText)}
              >
                {marks.length > 0 && <span className="cell-marks">{marks.map((m) => m.icon).join("")}</span>}
                <span className="cell-num">{i === 0 ? "START" : i}</span>
                {feats.corner ? <span className="corner">C{String(feats.corner)}</span> : null}
                {icon && <span className="cell-icon">{icon}</span>}
                <div className="cell-tokens">
                  {ids.map((id) => (
                    <Token
                      key={id}
                      id={id}
                      partner={race.racers[id].partner}
                      owner={race.racers[id].owner}
                      tripped={trippedOf(id)}
                      title={tokenTitle(g, race, id)}
                      small={ids.length > 2}
                      badges={hints.badges[id]}
                    />
                  ))}
                </div>
              </div>
            );
          })}
          <div className="cell finish" style={{ gridColumn: layout.finish.x + 1, gridRow: layout.finish.y + 1 }} title="Finish">
            <span className="cell-num">FINISH</span>
            <div className="cell-tokens">
              {(byCell.get(track.length) ?? []).map((id) => (
                <Token key={id} id={id} partner={race.racers[id].partner} owner={race.racers[id].owner} title={tokenTitle(g, race, id)} small />
              ))}
            </div>
          </div>
          {interior && (
            <div className="center" style={{ gridColumn: `2 / ${layout.w}`, gridRow: `2 / ${layout.h}` }}>
              {center}
            </div>
          )}
        </div>
        {interior ? (
          infoBar
        ) : (
          <div className="dock">
            {infoBar}
            {center}
          </div>
        )}
        <TurnOrder g={g} race={{ ...race, current: shownTurn }} />
        <Lineup g={g} race={{ ...race, current: shownTurn }} trippedOf={trippedOf} posOf={posOf} live={live} trackLength={track.length} hints={hints} />
      </section>
      <LogPanel g={g} entries={visible} collapsible={portrait} />
      {g.phase === "results" && caughtUp && <ResultsOverlay g={g} send={send} />}
    </div>
  );
}

/** Whirl tubes drawn as curves between their two ends, measured from the rendered cells. */
function Tubes({ boardRef, track }: { boardRef: React.RefObject<HTMLDivElement | null>; track: ReturnType<typeof getTrack> }) {
  const [paths, setPaths] = useState<{ key: string; d: string; a: [number, number]; b: [number, number] }[]>([]);
  useLayoutEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const compute = () => {
      const br = el.getBoundingClientRect();
      const mid = { x: br.width / 2, y: br.height / 2 };
      const centerOf = (space: number): [number, number] | null => {
        const c = el.querySelector(`[data-space="${space}"]`);
        if (!c) return null;
        const r = c.getBoundingClientRect();
        return [r.left - br.left + r.width / 2, r.top - br.top + r.height / 2];
      };
      const out: typeof paths = [];
      for (const [sp, f] of Object.entries(track.spaces)) {
        const a = Number(sp);
        if (f.whirl === undefined || Number(f.whirl) < a) continue;
        const b = Number(f.whirl);
        const pa = centerOf(a);
        const pb = centerOf(b);
        if (!pa || !pb) continue;
        // Bow the tube toward the middle of the board.
        const m = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
        const dx = mid.x - m[0];
        const dy = mid.y - m[1];
        const len = Math.hypot(dx, dy) || 1;
        // Arc well clear of the row of spaces between the ends (a quadratic curve peaks at half its bulge).
        const bulge = Math.min(150, Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) * 0.5);
        const ctrl = [m[0] + (dx / len) * bulge, m[1] + (dy / len) * bulge];
        out.push({ key: `${a}-${b}`, d: `M ${pa[0]} ${pa[1]} Q ${ctrl[0]} ${ctrl[1]} ${pb[0]} ${pb[1]}`, a: pa, b: pb });
      }
      setPaths((prev) => (JSON.stringify(prev) === JSON.stringify(out) ? prev : out));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }); // every render: the board can re-layout (or be replaced) without its size changing
  if (!paths.length) return null;
  return (
    <svg className="tubes" aria-hidden="true">
      {paths.map((p) => (
        <g key={p.key}>
          <path d={p.d} className="tube-outer" />
          <path d={p.d} className="tube-inner" />
          <circle cx={p.a[0]} cy={p.a[1]} r="6" className="tube-end" />
          <circle cx={p.b[0]} cy={p.b[1]} r="6" className="tube-end" />
        </g>
      ))}
    </svg>
  );
}

/** Arrow glyph pointing along the direction of travel at space i (opposite for backward arrows). */
function arrowIcon(layout: TrackLayout, i: number, v: number) {
  const here = layout.cells[i];
  const next = layout.cells[i + 1] ?? layout.finish;
  let dx = next.x - here.x;
  let dy = next.y - here.y;
  if (v < 0) [dx, dy] = [-dx, -dy];
  const glyph = dx > 0 ? "➡" : dx < 0 ? "⬅" : dy > 0 ? "⬇" : "⬆";
  return `${glyph}${v > 0 ? "+" : ""}${v}`;
}

function tokenTitle(g: MatchView, race: RaceState, id: string) {
  const r = race.racers[id];
  let t = `${racerTitle(id, r.extra, r.partner, r.gained)}\nPlayer: ${g.players[r.owner].name}`;
  if (r.copyOf) t += `\nCopying: ${racerName(r.copyOf, race.racers[r.copyOf]?.partner)}`;
  if (r.tripped) t += "\nTripped: skips the next main move";
  return t;
}

function Center({
  g,
  race,
  turnOf,
  dice,
  feed,
  current: currentEntry,
  repeat,
  slow,
  hints,
  caughtUp,
  skip,
  send,
  afk,
  compact,
}: {
  g: MatchView;
  race: RaceState;
  turnOf: string | null;
  dice?: LogEntry;
  feed: LogEntry[];
  current?: LogEntry;
  repeat: boolean;
  slow: boolean;
  hints: Hints;
  caughtUp: boolean;
  skip: () => void;
  send: (a: Action) => void;
  afk: number | null;
  compact?: boolean;
}) {
  const p = g.pending;
  const current = turnOf ? race.racers[turnOf] : null;
  const [afkLeft, setAfkLeft] = useState<number | null>(null);
  // Keep the last power callout up briefly even once playback has caught up.
  const [holdI, setHoldI] = useState<number | null>(null);
  useEffect(() => {
    if (!currentEntry?.power) return;
    setHoldI(currentEntry.i);
    const t = setTimeout(() => setHoldI(null), calloutMs(slow, repeat));
    return () => clearTimeout(t);
  }, [currentEntry?.i, currentEntry?.power, slow, repeat]);
  const callout = currentEntry?.power && (!caughtUp || holdI === currentEntry.i) ? currentEntry : null;
  useEffect(() => {
    if (afk === null) return setAfkLeft(null);
    const end = Date.now() + afk;
    const tick = () => setAfkLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [afk, p?.prompt]);

  return (
    <div className="center-inner">
      <div className="die-box">
        <div className="dice-row">
          {dice?.dice?.length ? (
            dice.dice.map((d, k, all) => (
              <div key={k} className="die-with-token">
                {/* Several dice: smaller; six for one racer (Dicey) smaller still, without a token under each. */}
                <Die face={d.face} rollKey={dice.i} size={all.length > 2 ? (compact ? 26 : 34) : compact ? (all.length > 1 ? 36 : 44) : all.length > 1 ? 52 : 64} />
                {all.length > 1 && all.some((x) => x.racer !== all[0].racer) && race.racers[d.racer] && <Token id={d.racer} partner={race.racers[d.racer].partner} owner={race.racers[d.racer].owner} small />}
              </div>
            ))
          ) : (
            <Die face={null} size={compact ? 44 : 64} />
          )}
        </div>
        {!current && g.phase === "race" && (
          <div className="now muted">
            <span>
              Before the race
              <br />
              <span className="small">&quot;before my race&quot; powers</span>
            </span>
          </div>
        )}
        {current && (
          <div className="now">
            <Token id={current.id} partner={current.partner} owner={current.owner} />
            <span>
              {possessive(racerName(current.id, current.partner))} turn
              <br />
              <span className="muted">{g.players[current.owner].name}</span>
            </span>
          </div>
        )}
      </div>
      <div className="prompt">
        <div className="feed">
          {(callout ? feed.filter((l) => l.i !== callout.i).slice(compact ? -1 : -2) : feed.slice(compact ? -2 : 0)).map((l, k, arr) => (
            <div key={l.i} className={`feed-line log-${l.kind} ${!callout && k === arr.length - 1 ? "newest" : ""}`}>
              {l.text}
            </div>
          ))}
        </div>
        {callout ? (
          <PowerCallout entry={callout} race={race} />
        ) : !caughtUp ? null : p && g.phase === "race" ? (
          p.player === g.you ? (
            <div className={`ask ${p.tag === "roll" ? "roll" : ""}`}>
              <div className="ask-text">{p.prompt}</div>
              <ScrollBody>
                <div className="ask-options">
                  {p.options.map((o) => (
                    <button key={o.id} className={o.id === "roll" ? "primary big-roll" : ""} onClick={() => send({ type: "answer", option: o.id })}>
                      {o.label}
                    </button>
                  ))}
                </div>
                <RollNotes hints={hints} />
                {afkLeft !== null && afkLeft <= 30 && <div className="muted small">Auto-choosing in {afkLeft}s</div>}
              </ScrollBody>
            </div>
          ) : (
            <div className="ask waiting">
              <div className="ask-text">
                Waiting for {g.players[p.player].name}: {p.prompt}
              </div>
              {hints.rollNotes.length > 0 && (
                <ScrollBody>
                  <RollNotes hints={hints} />
                </ScrollBody>
              )}
            </div>
          )
        ) : null}
        {!caughtUp && (
          <button className="link skip" onClick={skip}>
            skip animation ⏩
          </button>
        )}
      </div>
    </div>
  );
}

function TurnOrder({ g, race }: { g: MatchView; race: RaceState }) {
  const extra = race.extraTurns.filter((id) => race.racers[id]?.status === "track");
  const seq = race.order.flatMap((p) => tokensOf(race, p).map((r) => ({ p, r })));
  return (
    <div className="turn-order">
      <span className="muted">Turn order:</span>
      {seq.map(({ p, r }, k) => {
        return (
          <span key={r.id} className={`snake-chip ${race.current === r.id ? "now" : ""} ${r.status !== "track" ? "done" : ""}`} style={{ borderColor: playerColor(p) }}>
            {k > 0 && "→ "}
            <RacerIcon id={r.id} />
            {r.partner && <RacerIcon id={r.partner} />} {racerName(r.id, r.partner)}
          </span>
        );
      })}
      {extra.length > 0 && (
        <span className="extra-turns">
          ⏭ Extra turn{extra.length > 1 ? "s" : ""} next: {extra.map((id) => `${RACERS[id].emoji} ${RACERS[id].name}`).join(", ")}
        </span>
      )}
      {race.rolloff && race.rolloff.length > 0 && (
        <details className="rolloff-details">
          <summary className="muted">First player roll-off</summary>
          <Rolloff g={g} rounds={race.rolloff} label="" />
        </details>
      )}
    </div>
  );
}

function PowerCallout({ entry, race }: { entry: LogEntry; race: RaceState }) {
  const { holder, power } = entry.power!;
  const h = race.racers[holder];
  const def = RACERS[power];
  if (!h || !def) return null;
  const copied = power !== holder && power !== h.partner;
  // The title already names the racer and power, so drop a leading "Pep's Pep Talk: ".
  const idx = entry.text.indexOf(`${def.power}: `);
  const text = idx >= 0 && idx < 40 ? entry.text.slice(idx + def.power.length + 2) : entry.text;
  return (
    <div key={entry.i} className="ask callout" style={{ borderColor: playerColor(h.owner), boxShadow: `0 0 18px ${playerColor(h.owner)}55` }}>
      <div className="callout-head">
        <Token id={holder} partner={h.partner} owner={h.owner} />
        <div className="callout-title">
          {racerName(holder, h.partner)} · <span className="callout-power">{def.power}</span>
          {copied && <span className="muted small"> (from {def.name})</span>}
        </div>
      </div>
      <ScrollBody>
        <div className="callout-text">{text}</div>
        <div className="callout-rule power-text">{def.text}</div>
      </ScrollBody>
    </div>
  );
}

/**
 * The scrolling part of a prompt/callout box (below its title). The scrollbar is hidden, so when there's more
 * to see the edges fade and a small "more" pill appears; clicking it scrolls down.
 */
function ScrollBody({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ up: false, down: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const up = el.scrollTop > 2;
      const down = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      setMore((m) => (m.up === up && m.down === down ? m : { up, down }));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  });
  return (
    <div className="ask-body-wrap">
      <div ref={ref} className={`ask-body ${more.up ? "fade-top" : ""} ${more.down ? "fade-bottom" : ""}`}>
        {children}
      </div>
      {more.down && (
        <button
          type="button"
          className="scroll-more"
          aria-label="Scroll for more"
          onClick={(e) => {
            e.stopPropagation();
            ref.current?.scrollBy({ top: Math.max(40, (ref.current.clientHeight ?? 80) * 0.8), behavior: "smooth" });
          }}
        >
          ▾ more
        </button>
      )}
    </div>
  );
}

function RollNotes({ hints }: { hints: Hints }) {
  if (!hints.rollNotes.length) return null;
  return (
    <ul className="roll-notes">
      {hints.rollNotes.map((n, k) => (
        <li key={k}>{n}</li>
      ))}
    </ul>
  );
}

function Lineup({
  g,
  race,
  trippedOf,
  posOf,
  live,
  trackLength,
  hints,
}: {
  g: MatchView;
  race: RaceState;
  trippedOf: (id: string) => boolean;
  posOf: (id: string) => number | null;
  live: boolean;
  trackLength: number;
  hints: Hints;
}) {
  return (
    <div className="lineup">
      {race.order.flatMap((p) => tokensOf(race, p).map((r) => ({ p, r }))).map(({ p, r }) => {
        const d = RACERS[r.id];
        const pos = posOf(r.id);
        const status =
          live && r.place
            ? `🏁 ${ordinal(r.place)}`
            : pos === null
              ? "💀 out"
              : pos >= trackLength
                ? "🏁 finished"
                : trippedOf(r.id)
                  ? `space ${pos} · tripped`
                  : `space ${pos}`;
        const oracle = r.mem.oracle as string | undefined;
        const guess = race.turn?.flags[`guess:${r.id}`];
        return (
          <div key={r.id} className={`lineup-row ${race.current === r.id ? "current" : ""} ${r.status !== "track" ? "gone" : ""}`} title={tokenTitle(g, race, r.id)}>
            <Token id={r.id} partner={r.partner} owner={p} tripped={trippedOf(r.id)} badges={hints.badges[r.id]} />
            <div className="lineup-text">
              <div>
                <b>{racerName(r.id, r.partner)}</b> <span className="muted">({g.players[p].name})</span> <span className="lineup-status">{status}</span>
              </div>
              {[d, ...(r.partner && RACERS[r.partner] ? [RACERS[r.partner]] : [])].map((x) => (
                <div key={x.id} className="small">
                  {r.partner && <RacerIcon id={x.id} />} <b>{x.power}:</b> <span className="power-text">{x.text}</span>
                </div>
              ))}
              {r.extra && RACERS[r.extra] && (
                <div className="small borrowed">
                  + <RacerIcon id={r.extra} /> <b>{RACERS[r.extra].power}:</b> <span className="power-text">{RACERS[r.extra].text}</span>
                </div>
              )}
              {(r.gained ?? []).filter((x) => RACERS[x]).map((x) => (
                <div key={`gained-${x}`} className="small borrowed">
                  + <RacerIcon id={x} /> <b>{RACERS[x].power}:</b> <span className="power-text">{RACERS[x].text}</span>
                </div>
              ))}
              {r.copyOf && RACERS[r.copyOf] && <div className="small borrowed">🪞 copying {racerName(r.copyOf, race.racers[r.copyOf]?.partner)}</div>}
              {oracle && RACERS[oracle] && <div className="small borrowed">🔮 foresees <RacerIcon id={oracle} /> {RACERS[oracle].name} winning</div>}
              {guess !== undefined && <div className="small borrowed">🎓 called a {String(guess)} this turn</div>}
              {(hints.badges[r.id] ?? []).map((b, k) => (
                <div key={k} className="small hint">
                  {b.icon} {b.label}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function LogPanel({ g, entries, collapsible }: { g: MatchView; entries: LogEntry[]; collapsible?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [entries.length, open]);
  const lines = (
    <>
      {entries.map((l) => (
        <div key={l.i} className={`log-${l.kind}`}>
          {l.text}
        </div>
      ))}
      {!entries.length && <div className="muted">{g.phase === "race" ? "The race is about to begin…" : ""}</div>}
    </>
  );
  if (collapsible) {
    return (
      <details className="log-collapsible" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>What happened ({entries.length})</summary>
        <div className="log" ref={ref}>
          {lines}
        </div>
      </details>
    );
  }
  return (
    <aside className="log" ref={ref}>
      <h3>What happened</h3>
      {lines}
    </aside>
  );
}

/** Where each player's points came from in one race, with the running total after it. */
function PointsTable({ g, index }: { g: MatchView; index: number }) {
  const r = g.results[index];
  if (!r?.points?.length) return null;
  const runningTotal = (p: number) =>
    g.results.slice(0, index + 1).reduce((a, x) => a + (x.points?.find((b) => b.player === p)?.total ?? 0), 0);
  const rows = r.points.slice().sort((a, b) => runningTotal(b.player) - runningTotal(a.player) || b.total - a.total);
  const fmt = (n: number) => (n ? `${n > 0 ? "+" : ""}${n}` : "–");
  return (
    <table className="points-table">
      <thead>
        <tr>
          <th>Player</th>
          <th title="Points for finishing 1st or 2nd">Place</th>
          <th title="Points for stopping on star spaces">⭐ Stars</th>
          <th title="Points gained or lost from racer powers">Powers</th>
          <th>Race {index + 1}</th>
          <th>Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((b) => (
          <tr key={b.player}>
            <td>
              <span className="dot" style={{ background: playerColor(b.player) }} />
              {g.players[b.player].name}
            </td>
            <td>{fmt(b.place)}</td>
            <td>{fmt(b.stars)}</td>
            <td className="powers-cell">
              {b.powers.length
                ? b.powers.map((x) => (
                    <span key={x.power} className="power-pts" title={RACERS[x.power]?.text}>
                      <RacerIcon id={x.power} /> {RACERS[x.power]?.power ?? x.power} {fmt(x.n)}
                    </span>
                  ))
                : "–"}
            </td>
            <td>
              <b>{fmt(b.total)}</b>
            </td>
            <td>
              <b>{runningTotal(b.player)}</b>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Start-of-race lineup: each racer slides in, in turn order, then the overlay fades out. Click to skip. */
function RaceIntro({ g, slow, onDone }: { g: MatchView; slow: boolean; onDone: () => void }) {
  const race = g.race!;
  const track = getTrack(g.settings.trackId);
  const total = introMs(race.order.length, slow);
  const stagger = introStaggerMs(slow);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => done.current(), total);
    return () => clearTimeout(t);
  }, [total]);
  const first = race.order[0];
  return (
    <div className="intro-overlay" style={{ animationDelay: `${total - 450}ms` }} onClick={onDone} role="dialog" aria-label="Race lineup">
      <div className="intro-box">
        <div className="intro-title">
          Race {race.index + 1} of {g.settings.races} · {track.name}
        </div>
        <div className="intro-sub">
          <span style={{ color: playerColor(first) }}>{g.players[first].name}</span> goes first
          {race.index === 0 ? " (won the roll-off)" : " (farthest behind last race)"}
        </div>
        <div className="intro-lineup">
          {race.order.flatMap((p) => tokensOf(race, p).map((r) => ({ p, r }))).map(({ p, r }, k) => {
            const defs = [RACERS[r.id], ...(r.partner && RACERS[r.partner] ? [RACERS[r.partner]] : [])];
            return (
              <div key={r.id} className="intro-racer" style={{ animationDelay: `${250 + k * stagger}ms`, borderColor: playerColor(p) }}>
                <div className="intro-pos" style={{ background: playerColor(p) }}>
                  {k + 1}
                </div>
                <Token id={r.id} partner={r.partner} owner={p} />
                <div className="intro-name">{racerName(r.id, r.partner)}</div>
                <div className="intro-player" style={{ color: playerColor(p) }}>
                  {g.players[p].name}
                  {p === g.you && " (you)"}
                </div>
                {defs.map((d) => (
                  <div key={d.id} className="intro-power">
                    <b>{d.power}:</b> <span className="power-text">{d.text}</span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <div className="intro-skip muted">click anywhere to skip</div>
      </div>
    </div>
  );
}

function ResultsOverlay({ g, send }: { g: MatchView; send: (a: Action) => void }) {
  const idx = g.results.length - 1;
  const ready = g.you >= 0 && g.ready[g.you];
  return (
    <div className="overlay">
      <div className="card overlay-card">
        <ResultTable g={g} index={idx} />
        <h3>Points this race</h3>
        <PointsTable g={g} index={idx} />
        {g.you >= 0 && (
          <button className="primary big" disabled={ready} onClick={() => send({ type: "ready" })}>
            {ready ? "Waiting for others…" : idx + 1 < g.settings.races ? "On to the next race" : "See final results"}
          </button>
        )}
      </div>
    </div>
  );
}

function Done({ g, isHost }: { g: MatchView; isHost: boolean }) {
  return (
    <section className="panel done">
      <h2>
        🏆 {g.winners.map((w) => g.players[w].name).join(" & ")} {g.winners.length > 1 ? "win together! 🎉" : "wins!"}
      </h2>
      <ol className="final">
        {g.players
          .map((p, i) => ({ p, i }))
          .sort((a, b) => g.scores[b.i] - g.scores[a.i])
          .map(({ p, i }) => (
            <li key={i}>
              <span className="dot" style={{ background: playerColor(i) }} /> {p.name}: <b>{g.scores[i]}</b> {Math.abs(g.scores[i]) === 1 ? "pt" : "pts"}
            </li>
          ))}
      </ol>
      {g.results.map((r) => (
        <div key={r.index} className="done-race">
          <ResultTable g={g} index={r.index} />
          <PointsTable g={g} index={r.index} />
        </div>
      ))}
      <Teams g={g} />
      {isHost ? (
        <div className="row done-actions">
          <button className="primary big" onClick={() => getSocket().emit("room:rematch")}>
            🔁 Rematch (same players)
          </button>
          <button className="big" onClick={() => getSocket().emit("room:abort")}>
            Back to the lobby
          </button>
        </div>
      ) : (
        <p className="muted">Waiting for the host to start a rematch or go back to the lobby.</p>
      )}
    </section>
  );
}
