// Display names for racers on the track. In Tag Team mode one token is two racers combined.
import { RACERS } from "./racers/registry";
import type { RacerId } from "./types";

/** "Razz", or "Razz & Stilts" for a combined racer. */
export function racerName(id: RacerId, partner?: RacerId | null): string {
  const a = RACERS[id]?.name ?? id;
  return partner ? `${a} & ${RACERS[partner]?.name ?? partner}` : a;
}

export function racerEmoji(id: RacerId, partner?: RacerId | null): string {
  return (RACERS[id]?.emoji ?? "?") + (partner ? (RACERS[partner]?.emoji ?? "") : "");
}

/** The racers making up a token (one, or two in Tag Team mode). */
export function members(id: RacerId, partner?: RacerId | null): RacerId[] {
  return partner ? [id, partner] : [id];
}
