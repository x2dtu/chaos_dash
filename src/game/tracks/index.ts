import type { TrackDef } from "../defs";
import { fernGully } from "./fernGully";
import { whirlpoolBay } from "./whirlpoolBay";

/** Track registry. Stage 2: add a data file and list it here. */
export const TRACKS: Record<string, TrackDef> = {
  [fernGully.id]: fernGully,
  [whirlpoolBay.id]: whirlpoolBay,
};
export const DEFAULT_TRACK = fernGully.id;

export function getTrack(id: string): TrackDef {
  return TRACKS[id] ?? TRACKS[DEFAULT_TRACK];
}

/** Grid layout for drawing: walk right, turning clockwise after each corner. Finish is one step past the end. */
export function layoutTrack(t: TrackDef): { cells: { x: number; y: number }[]; finish: { x: number; y: number }; w: number; h: number } {
  const dirs = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  let d = 0;
  let x = 0;
  let y = 0;
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i <= t.length; i++) {
    pts.push({ x, y });
    if (t.corners.includes(i)) d = (d + 1) % 4;
    x += dirs[d][0];
    y += dirs[d][1];
  }
  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const norm = pts.map((p) => ({ x: p.x - minX, y: p.y - minY }));
  return {
    cells: norm.slice(0, t.length),
    finish: norm[t.length],
    w: Math.max(...norm.map((p) => p.x)) + 1,
    h: Math.max(...norm.map((p) => p.y)) + 1,
  };
}

export type TrackLayout = ReturnType<typeof layoutTrack>;

/** Rotate a layout 90° clockwise (wide boards become tall ones for narrow screens). */
export function rotateLayout(l: TrackLayout): TrackLayout {
  const rot = (p: { x: number; y: number }) => ({ x: l.h - 1 - p.y, y: p.x });
  return { cells: l.cells.map(rot), finish: rot(l.finish), w: l.h, h: l.w };
}
