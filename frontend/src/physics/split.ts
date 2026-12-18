/**
 * Splitting a drawing into separate objects, so players don't have to press
 * Done between every object. Everything drawn between two presses of Done is
 * split into:
 *
 *   1. Strokes are grouped by how close they are. Two pieces belong together if
 *      the gap between them is small compared to their combined size, so a
 *      parachutist hanging under the canopy or wheels drawn with a small gap stay
 *      attached, while a ball drawn far from a car becomes its own thing.
 *   2. In each group, a long, nearly straight line that is much wider than each
 *      thing touching it becomes a RAMP (fixed), even if a car was drawn standing
 *      on it. The rest is split again by gaps, so two cars drawn on one ramp
 *      become two cars. Curved lines (hills) are NOT ramps: they stay objects.
 *
 * Thresholds were measured on my 62 test drawings: gaps between parts of one
 * object were mostly under 12 px, at most 39 px (14% of the drawing's size), and
 * all 62 stay one piece each. My hand-drawn lines were 1.01-1.13x longer than
 * the straight distance between their ends; a hump is ~1.5x, zigzags 2.6x+.
 * All measurements are in canvas pixels.
 */
import type { Stroke } from "../ml/render";
import { boundingBox, closeLoop, distance, pathLength, type Point } from "./geometry";

export const MIN_GAP_PX = 25; // pieces closer than this always belong together
export const GAP_SHARE = 0.15; // ...or closer than 15% of the two pieces' combined size
export const MIN_RAMP_LENGTH_PX = 150; // shorter lines are objects (a stick), not ramps
export const MAX_RAMP_BEND = 1.2; // stroke length / end-to-end distance: nearly straight only
export const RAMP_DOMINANCE = 1.3; // a ramp must be 1.3x wider than anything standing on it

export interface SplitDrawing {
  ramps: Stroke[]; // each one becomes a fixed ramp on its own
  objects: Stroke[][]; // each group becomes one object
}

function toPoints([xs, ys]: Stroke): Point[] {
  return xs.slice(0, Math.min(xs.length, ys.length)).map((x, i) => [x, ys[i]] as Point);
}

function pointToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Smallest distance between two strokes (each a polyline), in pixels. */
export function strokeGap(a: Point[], b: Point[]): number {
  const toLine = (p: Point, line: Point[]) => {
    if (line.length === 1) return distance(p, line[0]);
    let best = Infinity;
    for (let i = 1; i < line.length; i++) best = Math.min(best, pointToSegment(p, line[i - 1], line[i]));
    return best;
  };
  let best = Infinity;
  for (const p of a) best = Math.min(best, toLine(p, b));
  for (const p of b) best = Math.min(best, toLine(p, a));
  return best;
}

const sizeOf = (points: Point[]) => {
  const box = boundingBox(points);
  return Math.max(box.width, box.height);
};

/**
 * Group strokes: repeatedly join the two closest groups while the gap between them
 * is at most max(MIN_GAP_PX, GAP_SHARE x the size of the two groups together).
 * Returns groups of indices into `paths`.
 */
export function groupByGaps(paths: Point[][]): number[][] {
  const groups = paths.map((_, i) => [i]);
  const gap = (a: number[], b: number[]) => {
    let best = Infinity;
    for (const i of a) for (const j of b) best = Math.min(best, strokeGap(paths[i], paths[j]));
    return best;
  };
  for (;;) {
    let bestPair: [number, number] | null = null;
    let bestGap = Infinity;
    for (let a = 0; a < groups.length; a++) {
      for (let b = a + 1; b < groups.length; b++) {
        const g = gap(groups[a], groups[b]);
        const together = sizeOf([...groups[a], ...groups[b]].flatMap((i) => paths[i]));
        if (g <= Math.max(MIN_GAP_PX, GAP_SHARE * together) && g < bestGap) {
          bestGap = g;
          bestPair = [a, b];
        }
      }
    }
    if (!bestPair) return groups;
    const [a, b] = bestPair;
    groups[a] = [...groups[a], ...groups[b]];
    groups.splice(b, 1);
  }
}

/** Long, open and nearly straight: a ramp. (A hill or a zigzag bends too much.) */
export function isRampLike(points: Point[]): boolean {
  if (points.length < 2 || closeLoop(points)) return false;
  const length = pathLength(points);
  const ends = distance(points[0], points[points.length - 1]);
  return length >= MIN_RAMP_LENGTH_PX && ends > 0 && length / ends <= MAX_RAMP_BEND;
}

export function splitDrawing(strokes: Stroke[]): SplitDrawing {
  const paths = strokes.map(toPoints);
  const usable = paths.map((_, i) => i).filter((i) => paths[i].length > 0);
  const widthOf = (indices: number[]) =>
    indices.length ? boundingBox(indices.flatMap((i) => paths[i])).width : 0;
  const regroup = (indices: number[]) =>
    groupByGaps(indices.map((i) => paths[i])).map((g) => g.map((k) => indices[k]));

  const ramps: number[] = [];
  const objects: number[][] = [];
  const pending = regroup(usable); // 1. group by gaps
  while (pending.length) {
    const group = pending.pop()!;
    // 2. Is the widest ramp-like line in this group much wider than the rest?
    const candidates = group.filter((i) => isRampLike(paths[i]));
    const widest = candidates.sort((a, b) => widthOf([b]) - widthOf([a]))[0];
    const rest = group.filter((i) => i !== widest);
    // Compare with each thing that stood on it, not with all of them together: a car
    // and a spring drawn far apart on one long ramp are each much narrower than the
    // ramp, even though together they span almost all of it
    const standing = rest.length ? regroup(rest) : [];
    const widestStanding = Math.max(0, ...standing.map(widthOf));
    if (widest !== undefined && widthOf([widest]) >= RAMP_DOMINANCE * widestStanding) {
      ramps.push(widest);
      pending.push(...standing); // what stood on it may be several objects
    } else {
      objects.push(group);
    }
  }
  return {
    ramps: ramps.sort((a, b) => a - b).map((i) => strokes[i]),
    objects: objects
      .map((g) => g.sort((x, y) => x - y))
      .sort((a, b) => a[0] - b[0]) // in drawing order
      .map((g) => g.map((i) => strokes[i])),
  };
}
