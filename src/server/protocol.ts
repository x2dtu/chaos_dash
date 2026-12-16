import type { MatchSettings, MatchView } from "../game/types";

export interface LobbySeat {
  kind: "human" | "ai";
  name: string;
  connected: boolean;
  isHost: boolean;
}

export interface LobbyView {
  code: string;
  seats: LobbySeat[];
  settings: MatchSettings;
  you: number;
  isHost: boolean;
}

export interface RoomUpdate {
  lobby: LobbyView;
  game: MatchView | null;
  /** Ms until an AFK human's current choice is made for them, if a timer is running. */
  afkDeadline?: number | null;
  /** Increments on every game state change. */
  rev: number;
}
