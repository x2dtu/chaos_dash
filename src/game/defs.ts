import type { Ctx } from "./race";
import type { PendingOption, RaceEvent, RacerId } from "./types";

/**
 * A racer's power. Every hook receives `self`: the racer *holding* the power, which may be a copier
 * (Mimic, Mystery Box, Echo). Use `c.mem(self, id)` for per-race state so it belongs to the holder.
 */
export interface PowerHooks {
  /** "Before my race": runs once during race setup, in turn order. */
  beforeRace?(c: Ctx, self: RacerId): void;
  /** Start of any racer's turn (before "before my main move"). */
  turnStart?(c: Ctx, self: RacerId, current: RacerId): void;
  /** "Before my main move". Called for every holder in trigger order; most powers check self === current. */
  beforeMainMove?(c: Ctx, self: RacerId, current: RacerId): void;
  /** Return true to skip the current racer's main move (e.g. Showboat). */
  skipMainMove?(c: Ctx, self: RacerId, current: RacerId): boolean;
  /** "Instead of rolling" options offered on the holder's own roll prompt. */
  mainMoveAlternatives?(c: Ctx, self: RacerId): PendingOption[];
  /** Carry out an alternative chosen from mainMoveAlternatives. */
  doAlternative?(c: Ctx, self: RacerId, option: string): void;
  /** Rerolls this power grants `roller` per turn. */
  rerollGrants?(c: Ctx, self: RacerId, roller: RacerId): number;
  /** Owner-only: adjust the final die face (after rerolls, before face triggers). */
  adjustFace?(c: Ctx, self: RacerId, face: number): number;
  /** Owner-only: adjust the main-move distance before modifiers (e.g. doubling). */
  ownDistance?(c: Ctx, self: RacerId, dist: number): number;
  /** Additive modifier to `roller`'s main move. Non-zero results count as the power taking effect. */
  mainMoveModifier?(c: Ctx, self: RacerId, roller: RacerId): number;
  /** Subscribe to queued race events. */
  onEvent?(c: Ctx, self: RacerId, ev: RaceEvent): void;
  /** A racer `mover` would end up on `space`; return a replacement space, or null. */
  redirectArrival?(c: Ctx, self: RacerId, mover: RacerId, space: number): number | null;
  /** Return true to block `mover` from finishing by overshooting. */
  blocksOvershoot?(c: Ctx, self: RacerId, mover: RacerId): boolean;
  /** Called synchronously when any racer finishes. */
  afterFinish?(c: Ctx, self: RacerId, racer: RacerId, place: number): void;
  /** While moving, don't count spaces with other racers on them. */
  hops?: boolean;

  // ---- Display hints (read-only; run on the client from public state; must not change anything) ----
  /** Marks to draw on board spaces (e.g. Boulder's blocked space). */
  boardMarks?(c: Ctx, self: RacerId): (Hint & { space: number })[];
  /** Badges to draw on racer tokens (e.g. Oracle's prediction). */
  badges?(c: Ctx, self: RacerId): (Hint & { racer: RacerId })[];
  /** Notes shown next to the roll prompt while `roller` is about to roll (e.g. "1: Wiggles cancels it"). */
  rollNotes?(c: Ctx, self: RacerId, roller: RacerId): string[];
}

export interface Hint {
  icon: string;
  label: string;
}

export interface RacerDef extends PowerHooks {
  id: RacerId;
  name: string;
  emoji: string;
  /**
   * Optional art: a path under /public (e.g. "/racers/brewster.png") or a full URL. When set, it replaces the
   * emoji everywhere the racer is drawn; the emoji is still used in text and if the image fails to load.
   */
  image?: string;
  color: string;
  power: string;
  text: string;
  /** Rough 1-5 value for AI drafting. */
  strength: number;
}

export interface TrackFeature {
  icon: string;
  label: (value: unknown) => string;
  /** Called when a racer stops on a space with this feature (before any racer powers). */
  onStop?(c: Ctx, racer: RacerId, value: unknown, ev: Extract<RaceEvent, { t: "stopped" }>): void;
}

export interface TrackDef {
  id: string;
  name: string;
  /** Number of spaces (0 = Start ... length-1 = last space). The finish is past the last space. */
  length: number;
  /** Spaces after which the drawn track turns 90° clockwise. */
  corners: number[];
  spaces: Record<number, Record<string, unknown>>;
}
