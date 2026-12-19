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
  /** The holder can't roll for its main move: only its mainMoveAlternatives are offered (e.g. Bluffer). */
  replacesRoll?: boolean;
  /**
   * True if this power could still knock out or set back its holder when it's the last racer on the track
   * (e.g. Rocket's 6). Such a racer has to play on: it isn't offered "End the race now".
   */
  riskyAlone?(c: Ctx, self: RacerId): boolean;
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
  /** Return true to make `roller`'s main move go backwards. An even number of reversals is a forward move. */
  mainMoveReverses?(c: Ctx, self: RacerId, roller: RacerId): boolean;
  /** Every die roll in the race (not just main moves): force `roller`'s result (e.g. always 1), or null. */
  forceDie?(c: Ctx, self: RacerId, roller: RacerId | null): number | null;
  /** Every die roll in the race, after forcing: may replace the result (e.g. reroll sixes). */
  afterDie?(c: Ctx, self: RacerId, roller: RacerId | null, face: number): number;
  /** After `roller` settles on a main-move roll: return true to force one reroll (ask the holder's owner inside). */
  forceReroll?(c: Ctx, self: RacerId, roller: RacerId, face: number): boolean;
  /** Owner-only: while tripped, roll the main move instead of skipping it (then stand up). */
  rollsWhileTripped?(c: Ctx, self: RacerId): boolean;
  /** When the race ends (including a called-off race), for holders still on the track. No choices here. */
  atRaceEnd?(c: Ctx, self: RacerId): void;
  /** Subscribe to queued race events. */
  onEvent?(c: Ctx, self: RacerId, ev: RaceEvent): void;
  /** A racer `mover` would end up on `space`; return a replacement space, or null. */
  redirectArrival?(c: Ctx, self: RacerId, mover: RacerId, space: number): number | null;
  /** Return true to block `mover` from finishing by overshooting. */
  blocksOvershoot?(c: Ctx, self: RacerId, mover: RacerId): boolean;
  /** A racer is about to finish 1st: return true if this power took over (e.g. knocked it out instead). */
  interceptFinish?(c: Ctx, self: RacerId, racer: RacerId): boolean;
  /** Owner-only, single-die rolls: after the roll settles, may keep rolling. Returns the main-move base, or null for no move. */
  extendRoll?(c: Ctx, self: RacerId, face: number): number | null;
  /** Owner-only: how many dice the main move rolls (default 1). */
  mainDice?(c: Ctx, self: RacerId): number;
  /** Owner-only, multi-dice rolls: turn the dice into a main-move base, or null for no move. */
  pickFromDice?(c: Ctx, self: RacerId, faces: number[]): number | null;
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
  /** Internal: which set the racer comes from (1 = the original 36, 2 = Stage 2). Not shown in the game yet. */
  stage: 1 | 2;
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
