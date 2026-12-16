import type { RacerDef } from "../defs";

/** Filled in by ./index.ts. Lives in its own module so racer files can look up other racers without import cycles. */
export const RACERS: Record<string, RacerDef> = {};
