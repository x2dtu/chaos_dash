// Core game types. Everything in MatchState is plain JSON so the engine can snapshot and replay it.

export type RacerId = string;
export type PlayerIdx = number;

export interface PlayerInfo {
  name: string;
  kind: "human" | "ai";
}

export interface ScoringConfig {
  /** Points per race index, for 1st and 2nd place. */
  places: [number, number][];
  star: number;
}

export interface MatchSettings {
  trackId: string;
  races: number;
  /** Tag Team mode: each player runs two racers combined into one token (both powers), and drafts twice as many. */
  duo?: boolean;
  /** Room pacing: AI waits longer and moves animate slower so humans can follow. Default on. */
  slowAi?: boolean;
}

/** One question owed by one player. Every choice in the game is "pick one of these options". */
export interface PendingOption {
  id: string;
  label: string;
}
export interface Pending {
  player: PlayerIdx;
  /** The racer whose power (or turn) is asking. */
  racer?: RacerId;
  /** Machine-readable kind of question, used by the AI (e.g. "roll", "reroll", "brewster"). */
  tag: string;
  prompt: string;
  options: PendingOption[];
}

export interface RacerState {
  id: RacerId;
  owner: PlayerIdx;
  pos: number;
  status: "track" | "finished" | "out";
  tripped: boolean;
  place?: number;
  /** Tag Team mode: the second racer combined into this token. Its power is this token's too. */
  partner?: RacerId;
  /** Power borrowed for this race (Mystery Box, Echo). */
  extra?: string;
  /** Powers gained mid-race that stack (Sponge). Not lent to copiers. */
  gained?: string[];
  /** Racer currently copied (Mimic). */
  copyOf?: RacerId | null;
  /** Position among its player's tokens in turn order (a player with an extra racer has two). */
  seq?: number;
  /** Per-race memory for powers, keyed by power id. Belongs to the racer holding the power. */
  mem: Record<string, unknown>;
}

export interface TurnState {
  racer: RacerId;
  startPos: number;
  face?: number;
  /** Every die rolled for this main move (six for Dicey, each roll for Daredevil). */
  faces?: number[];
  mainCancelled?: boolean;
  /** Per-turn flags, keyed by any string (e.g. "reroll:abra"). */
  flags: Record<string, number | boolean | string>;
}

export interface RaceState {
  index: number;
  /** Players in turn order, starting with this race's first player. */
  order: PlayerIdx[];
  rolloff?: number[][];
  racers: Record<RacerId, RacerState>;
  /** Index into `order` of the player whose normal turn it is (or was). */
  normalIdx: number;
  /** Which of that player's tokens took the turn (players with an extra racer have two). */
  normalTok?: number;
  /** Boars (Rodeo): a piece that gives its rider +2 to the main move. Riderless boars sit on `pos`. */
  boars?: { holder: RacerId; rider: RacerId | null; pos: number }[];
  /** Racers owed extra turns, taken before normal order resumes. */
  extraTurns: RacerId[];
  current: RacerId | null;
  turn: TurnState | null;
  turnCount: number;
  setupDone: boolean;
  started: boolean;
  finishers: RacerId[];
  knockouts: RacerId[];
  over: boolean;
  /** The race was called off (Sore Loser): it ends with no further places awarded. */
  cancelled?: boolean;
  /** "When the race ends" powers have run. */
  endHooksDone?: boolean;
  /** Consecutive turns in which no racer changed space or status. */
  stall?: number;
  /** Positions at the start of the current turn (for stall detection). */
  sigBefore?: string;
  /** Last die shown in the UI. */
  lastDie?: { racer: RacerId; face: number; label?: string };
}

export type PointsSource = "place" | "star" | "power";

/** Where one player's points came from in one race. */
export interface PointsBreakdown {
  player: PlayerIdx;
  place: number;
  stars: number;
  /** Per power (racer power id), in the order first earned. */
  powers: { power: string; n: number }[];
  total: number;
}

export interface RaceResult {
  index: number;
  points: PointsBreakdown[];
  places: { racer: RacerId; partner?: RacerId; owner: PlayerIdx; place: number | null; out: boolean; pos: number }[];
  /** Racers that finished 1st. */
  winners: RacerId[];
  /** The race was called off before 2nd place was taken. */
  cancelled?: boolean;
  /** Player whose racer finished farthest behind. */
  farthestBehind: PlayerIdx;
}

export interface LogEntry {
  i: number;
  race: number;
  text: string;
  /** "move" | "power" | "track" | "die" | "system" | "turn" | "points" */
  kind: string;
  /** Racer positions after this entry, for step-by-step animation. */
  snap?: { pos: Record<RacerId, number | null>; tripped: RacerId[] };
  depth?: number;
  /** Dice shown on screen for this entry (main roll, reroll, Sir Clash's duel). */
  dice?: { racer: RacerId; face: number }[];
  /** Points change shown on screen (scoreboard catches up as entries play). */
  points?: { player: PlayerIdx; n: number; source: PointsSource; power?: string };
  /** The racer power behind this entry, for the on-screen callout. */
  power?: { holder: RacerId; power: string };
  /** On "turn" entries: whose turn starts. */
  turnOf?: RacerId;
  /** On a race's opening entry: clients play the lineup intro here. */
  intro?: boolean;
}

export interface Segment {
  kind: "setup" | "turn";
  snap: string;
  logLen: number;
  answers: string[];
}

export type Phase = "draft" | "pick" | "race" | "results" | "done";

export interface MatchState {
  /** Unique per match (a rematch gets a new one). */
  id: string;
  players: PlayerInfo[];
  settings: MatchSettings;
  scoring: ScoringConfig;
  phase: Phase;
  scores: number[];
  draft: {
    revealed: RacerId[];
    rolloff: number[][];
    order: PlayerIdx[];
    pickIdx: number;
    hands: RacerId[][];
  };
  used: RacerId[][];
  /** Each player's secret pick for the coming race: one racer, or two in Tag Team mode. */
  picks: (RacerId[] | null)[];
  race: RaceState | null;
  results: RaceResult[];
  ready: boolean[];
  pending: Pending | null;
  seg: Segment | null;
  log: LogEntry[];
  rng: number;
  /** Scripted dice for tests: consumed before the RNG. */
  script: number[];
  winners: PlayerIdx[];
}

export type Action =
  | { type: "draft"; racer: RacerId }
  | { type: "pick"; racers: RacerId[] }
  | { type: "answer"; option: string }
  | { type: "ready" };

export type MatchView = Omit<MatchState, "seg" | "rng" | "script" | "picks"> & {
  you: PlayerIdx;
  /** Your own pick, or everyone's once revealed. Others' hidden picks are `"hidden"`. */
  picks: (RacerId[] | null | "hidden")[];
  acting: PlayerIdx[];
};

// ---------- Race events ----------

export interface Cause {
  holder: RacerId;
  power: string;
}

export type RaceEvent =
  | { t: "turnStart"; racer: RacerId }
  | { t: "rerolled"; racer: RacerId; source: string; n: number }
  /** `die`: which die, when the main move rolls several (Dicey). */
  | { t: "faceFinal"; racer: RacerId; face: number; die?: number }
  | { t: "moved"; racer: RacerId; from: number; to: number; passed: RacerId[]; kind: MoveKind; by?: Cause }
  /** `src`: the track feature that warped the racer here, if any (e.g. "whirl"). */
  | { t: "stopped"; racer: RacerId; space: number; others: RacerId[]; via: "move" | "warp"; src?: string }
  | { t: "warped"; racer: RacerId; from: number; to: number; by?: Cause }
  | { t: "powerUsed"; holder: RacerId; power: string; what: string }
  | { t: "tripped"; racer: RacerId }
  | { t: "knockedOut"; racer: RacerId }
  | { t: "finished"; racer: RacerId; place: number }
  | { t: "turnEnd"; racer: RacerId; startPos: number; endPos: number }
  /** After a racer's main move that was rolled (moved, cancelled or not): `face` is the final die face. */
  | { t: "mainRolled"; racer: RacerId; face: number };

export type MoveKind = "main" | "power" | "arrow";
