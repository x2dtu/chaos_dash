// Playback pacing shared by the client (step-by-step animation) and the server (AI waits for it).
import type { LogEntry } from "./types";

/** How long a power callout stays on screen. */
export const CALLOUT_MS = 1300;
export const CALLOUT_SLOW_MS = 3000;
/** Repeats of the same racer's power in a row (Pep Talk, Magnet's pull, ...) play faster. */
export const CALLOUT_REPEAT_FACTOR = 0.5;

/** Runs of the same racer's power at least this long (within one turn) get shortened. */
export const CALLOUT_REPEAT_MIN_RUN = 3;

/**
 * True if log[k] is a callout that repeats the previous callout's racer and power within the same turn,
 * in a run of at least CALLOUT_REPEAT_MIN_RUN callouts. The first callout of a run always plays in full.
 * Entries without a power (track effects, moves) between them don't break a run.
 */
export function isRepeatCallout(log: LogEntry[], k: number): boolean {
  const e = log[k];
  if (!e?.power) return false;
  const same = (x: LogEntry) => x.power!.holder === e.power!.holder && x.power!.power === e.power!.power;
  let before = 0;
  for (let j = k - 1; j >= 0; j--) {
    const p = log[j];
    if (p.kind === "turn" || p.race !== e.race) break;
    if (!p.power) continue;
    if (!same(p)) break;
    before++;
  }
  if (before === 0) return false;
  let after = 0;
  for (let j = k + 1; j < log.length; j++) {
    const p = log[j];
    if (p.kind === "turn" || p.race !== e.race) break;
    if (!p.power) continue;
    if (!same(p)) break;
    after++;
  }
  return before + 1 + after >= CALLOUT_REPEAT_MIN_RUN;
}

export function calloutMs(slow: boolean, repeat: boolean): number {
  return (slow ? CALLOUT_SLOW_MS : CALLOUT_MS) * (repeat ? CALLOUT_REPEAT_FACTOR : 1);
}

/** The lineup intro at the start of a race: each racer slides in, then the lineup holds briefly. */
export function introStaggerMs(slow: boolean): number {
  return slow ? 1400 : 900;
}
/** Total intro time; the full lineup then stays up long enough to read everyone's powers. */
export function introMs(racers: number, slow: boolean): number {
  return 600 + racers * introStaggerMs(slow) + (slow ? 6000 : 3500);
}
