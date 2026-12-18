import type { RacerDef } from "../defs";

/** Filled in by ./index.ts. Lives in its own module so racer files can look up other racers without import cycles. */
export const RACERS: Record<string, RacerDef> = {};

/** Powers that only work outside a race (between races): copiers and power-gainers can't use them. */
export const OUTSIDE_RACE = new Set(["comebackkid"]);
