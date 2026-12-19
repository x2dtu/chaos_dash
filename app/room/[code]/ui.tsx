"use client";
import { useState } from "react";
import { RACERS } from "../../../src/game/racers";
import type { Hint } from "../../../src/game/defs";
import type { RacerId } from "../../../src/game/types";

export const PLAYER_COLORS = ["#ff5d5d", "#4da3ff", "#3ddc84", "#ffc53d", "#c77dff", "#2ee6d6"];
export const playerColor = (p: number) => PLAYER_COLORS[p % PLAYER_COLORS.length];

/** A racer's picture: its image if it has one (falling back to the emoji if it fails to load), else its emoji. */
export function RacerIcon({ id, size = "1em" }: { id: RacerId; size?: string }) {
  const r = RACERS[id];
  const [broken, setBroken] = useState(false);
  if (!r) return <>?</>;
  if (r.image && !broken)
    return <img className="racer-img" src={r.image} alt={r.name} style={{ width: size, height: size }} onError={() => setBroken(true)} draggable={false} />;
  return <>{r.emoji}</>;
}

export function racerTitle(id: RacerId, extra?: string, partner?: RacerId, gained?: string[]) {
  const r = RACERS[id];
  if (!r) return id;
  let t = `${r.name} — ${r.power}: ${r.text}`;
  if (partner && RACERS[partner]) t += `\n${RACERS[partner].name} — ${RACERS[partner].power}: ${RACERS[partner].text}`;
  if (extra && RACERS[extra]) t += `\nBorrowed: ${RACERS[extra].name}'s ${RACERS[extra].power}: ${RACERS[extra].text}`;
  for (const g of gained ?? []) if (RACERS[g]) t += `\nSoaked up: ${RACERS[g].name}'s ${RACERS[g].power}: ${RACERS[g].text}`;
  return t;
}

export function RacerCard({
  id,
  owner,
  onClick,
  disabled,
  selected,
  dim,
  note,
}: {
  id: RacerId;
  owner?: number | null;
  onClick?: () => void;
  disabled?: boolean;
  selected?: boolean;
  dim?: boolean;
  note?: string;
}) {
  const r = RACERS[id];
  const cls = ["racer-card", onClick && !disabled ? "clickable" : "", selected ? "selected" : "", dim ? "dim" : ""].join(" ");
  return (
    <div
      className={cls}
      style={{ borderColor: owner != null ? playerColor(owner) : undefined }}
      onClick={disabled ? undefined : onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick && !disabled ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && !disabled && (e.key === "Enter" || e.key === " ")) onClick();
      }}
    >
      <div className="racer-head">
        <span className="racer-emoji" style={{ background: r.color }}>
          <RacerIcon id={id} size="80%" />
        </span>
        <div>
          <div className="racer-name">{r.name}</div>
          <div className="racer-power">{r.power}</div>
        </div>
      </div>
      <div className="racer-text power-text">{r.text}</div>
      {note && <div className="racer-note">{note}</div>}
    </div>
  );
}

export function Token({
  id,
  owner,
  tripped,
  title,
  small,
  badges,
  partner,
}: {
  id: RacerId;
  owner: number;
  tripped?: boolean;
  title?: string;
  small?: boolean;
  badges?: Hint[];
  /** Tag Team: the second racer in this token (drawn as two halves). */
  partner?: RacerId;
}) {
  const r = RACERS[id];
  const p = partner ? RACERS[partner] : undefined;
  const t = [title ?? racerTitle(id, undefined, partner), ...(badges ?? []).map((b) => `${b.icon} ${b.label}`)].join("\n");
  const background = p ? `linear-gradient(90deg, ${r?.color} 50%, ${p.color} 50%)` : r?.color;
  return (
    <span className="token-wrap" title={t}>
      <span
        className={`token ${tripped ? "tripped" : ""} ${small ? "small" : ""} ${p ? "duo" : ""}`}
        style={{ background, boxShadow: `0 0 0 3px ${playerColor(owner)}` }}
      >
        {p ? (
          <>
            <span className="half">
              <RacerIcon id={id} size="100%" />
            </span>
            <span className="half">
              <RacerIcon id={partner!} size="100%" />
            </span>
          </>
        ) : (
          <RacerIcon id={id} size="82%" />
        )}
      </span>
      {badges && badges.length > 0 && <span className="token-badges">{badges.map((b) => b.icon).join("")}</span>}
    </span>
  );
}

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]],
};

export function Die({ face, rollKey, size = 64 }: { face: number | null; rollKey?: number; size?: number }) {
  return (
    <svg key={rollKey} className="die rolling" viewBox="0 0 100 100" width={size} height={size} aria-label={face ? `Die showing ${face}` : "Die"}>
      <rect x="4" y="4" width="92" height="92" rx="18" fill="#f7f3ea" stroke="#2a2d34" strokeWidth="4" />
      {(face ? PIPS[face] ?? [] : []).map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="9" fill="#1d2027" />
      ))}
      {!face && (
        <text x="50" y="62" textAnchor="middle" fontSize="36" fill="#999">
          ?
        </text>
      )}
    </svg>
  );
}
