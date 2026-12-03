import { createRng } from '@mathscript/shared';

// Pure layout math for the visuals, kept out of the component files so it can be unit tested.

export interface Point {
  x: number;
  y: number;
}

/** Cell size, in SVG units, for one countable object. */
export const CELL = 44;

/** Positions for `count` objects in rows of `perRow`, starting at (x0, 0). */
export function gridLayout(count: number, perRow: number, x0 = 0): Point[] {
  return Array.from({ length: count }, (_, i) => ({
    x: x0 + (i % perRow) * CELL,
    y: Math.floor(i / perRow) * CELL,
  }));
}

/**
 * Non-overlapping random positions in a box big enough for `count` objects. The same seed always
 * gives the same picture, so a printed worksheet matches the one on screen.
 */
export function scatterLayout(
  count: number,
  seed: number,
): { points: Point[]; width: number; height: number } {
  const cols = Math.max(3, Math.ceil(Math.sqrt(count * 2.2)));
  const rows = Math.max(2, Math.ceil((count * 2.2) / cols));
  const width = cols * CELL;
  const height = rows * CELL;
  const rng = createRng(seed);
  const points: Point[] = [];
  const minDist = CELL * 1.05;
  for (let i = 0; i < count; i++) {
    let best: Point = { x: 0, y: 0 };
    let bestGap = -1;
    // Try a few spots and keep the one farthest from the others (always terminates).
    for (let t = 0; t < 30; t++) {
      const p = { x: rng.next() * (width - CELL), y: rng.next() * (height - CELL) };
      const gap = Math.min(Infinity, ...points.map((q) => Math.hypot(p.x - q.x, p.y - q.y)));
      if (gap > bestGap) {
        best = p;
        bestGap = gap;
      }
      if (gap >= minDist) break;
    }
    points.push({ x: Math.round(best.x), y: Math.round(best.y) });
  }
  return { points, width, height };
}

/** The tick values of a number line, avoiding floating-point drift (0.1 + 0.2). */
export function ticks(min: number, max: number, step: number): number[] {
  const n = Math.round((max - min) / step);
  return Array.from({ length: n + 1 }, (_, i) => Number((min + i * step).toFixed(10)));
}

/** "1/4"-style labels aren't needed yet; decimals print without trailing zeros. */
export const tickLabel = (v: number) => String(Number(v.toFixed(6)));
