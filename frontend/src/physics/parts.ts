/**
 * Part detection: finding the functional parts of a drawing from its geometry.
 *
 * The classifier says WHAT a drawing is ("car"). Part detection says HOW it's
 * built: where the wheels are and how big and round they are. That's what makes
 * "parts matter" in the game: big wheels drive faster, lumpy wheels ride bumpy.
 *
 * People rarely draw wheels as neat closed circles. Measured on my own 21
 * vehicle drawings, wheels are often a U or an arch hanging from the body (the
 * body's edge is the top of the wheel), an open "C", or a tiny hook under a
 * skateboard. So a wheel is any stroke that:
 *   1. is round: a circle fitted to its points matches them closely
 *      (average error at most 30% of the radius)
 *   2. goes at least ~150° around that circle: an arch or C counts; a gentle
 *      curve or a straight line doesn't
 *   3. reaches the bottom of the drawing: wheels touch the ground, while windows,
 *      roofs and decorations don't. "Bottom" is measured along the drawing's own
 *      direction, so a tilted skateboard works too
 *   4. is a part, not the whole thing: small compared to the drawing, and the
 *      drawing has other strokes (a lone circle is a ball)
 *   5. is not inside a bigger wheel: a hubcap belongs to its wheel
 * A closed loop must also not be long and thin (roundness at least 0.7), so
 * a 1:2 rectangle like a door isn't a wheel; a square wheel is allowed and
 * will just ride bumpy. All measurements are in canvas pixels.
 */
import { boundingBox, closeLoop, convexHull, distance, pathLength, signedArea, simplify, type Point } from "./geometry";
import type { Stroke } from "../ml/render";

export const MAX_FIT_ERROR = 0.3; // average distance from the fitted circle, as a share of its radius
export const MIN_ARC_DEGREES = 150; // how far around the circle the stroke must go
export const MIN_BOTTOM_REACH = 0.8; // a wheel's lowest point must be in the bottom 20% of the drawing
export const MAX_WHEEL_SHARE = 0.35; // a wheel's box may cover at most 35% of the drawing's box
export const MIN_LOOP_ROUNDNESS = 0.7; // closed loops: excludes long thin shapes (a 1:2 rectangle is 0.698)
export const MIN_WHEEL_RADIUS_PX = 4;

export interface Wheel {
  strokeIndex: number; // which stroke of the drawing is this wheel
  center: Point; // fitted circle center, canvas pixels
  radius: number; // fitted circle radius, pixels
  lumpiness: number; // fit error: 0 = perfect circle, ~0.1 = hand-drawn, 0.3 = very lumpy
  arcDegrees: number; // how far around the circle the stroke goes (360 = all the way)
  closed: boolean; // drawn as a closed loop (vs an open arch or C)
  outline: Point[]; // the stroke's points (the closed loop, if it is one)
}

export interface CircleFit {
  center: Point;
  radius: number;
  error: number; // root-mean-square distance from the circle, divided by the radius
  arcDegrees: number; // angle covered by the points, seen from the center
}

function toPoints([xs, ys]: Stroke): Point[] {
  return xs.slice(0, Math.min(xs.length, ys.length)).map((x, i) => [x, ys[i]] as Point);
}

/**
 * Least-squares circle fit (Kåsa method): finds the circle x² + y² + Dx + Ey + F = 0
 * that best matches the points, by solving a small linear system. Works for full
 * circles and for arcs. Points are centered first for numerical accuracy.
 */
export function fitCircle(points: Point[]): CircleFit | null {
  const n = points.length;
  if (n < 3) return null;
  const mx = points.reduce((s, p) => s + p[0], 0) / n;
  const my = points.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0;
  for (const [px, py] of points) {
    const x = px - mx, y = py - my, z = x * x + y * y;
    sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; sz += z;
  }
  // Normal equations (sums of x and y are 0 after centering):
  //   [sxx sxy] [D]   [-sxz]        F = -sz / n
  //   [sxy syy] [E] = [-syz]
  const det = sxx * syy - sxy * sxy;
  if (Math.abs(det) < 1e-9) return null; // points on a straight line
  const D = (-sxz * syy + syz * sxy) / det;
  const E = (-syz * sxx + sxz * sxy) / det;
  const F = -sz / n;
  const cx = -D / 2, cy = -E / 2;
  const r2 = cx * cx + cy * cy - F;
  if (r2 <= 0) return null;
  const radius = Math.sqrt(r2);
  const center: Point = [cx + mx, cy + my];

  const error = Math.sqrt(points.reduce((s, p) => s + (distance(p, center) - radius) ** 2, 0) / n) / radius;
  // Covered angle = 360° minus the biggest empty gap between the points' directions
  const angles = points.map(([x, y]) => Math.atan2(y - center[1], x - center[0])).sort((a, b) => a - b);
  let gap = angles[0] + 2 * Math.PI - angles[n - 1];
  for (let i = 1; i < n; i++) gap = Math.max(gap, angles[i] - angles[i - 1]);
  return { center, radius, error, arcDegrees: ((2 * Math.PI - gap) * 180) / Math.PI };
}

/** Area-weighted center of a polygon (its balance point). */
export function polygonCentroid(polygon: Point[]): Point {
  let cx = 0, cy = 0, twiceArea = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    const cross = x1 * y2 - x2 * y1;
    twiceArea += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  if (Math.abs(twiceArea) < 1e-9) {
    const n = polygon.length;
    return [polygon.reduce((s, p) => s + p[0], 0) / n, polygon.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * twiceArea), cy / (3 * twiceArea)];
}

/** Circularity 4π·A/P²: 1 for a circle, about 0.79 for a square, lower for long thin shapes. */
export function roundness(loop: Point[]): number {
  const perimeter = pathLength([...loop, loop[0]]);
  if (perimeter === 0) return 0;
  return (4 * Math.PI * Math.abs(signedArea(loop))) / (perimeter * perimeter);
}

/**
 * The smallest rectangle around the points, at any angle ("minimum-area
 * bounding rectangle"). One side of it always lies along an edge of the convex
 * hull, so we try each hull edge's direction and keep the smallest box.
 */
export function minAreaRect(points: Point[]): { length: number; width: number; angle: number } {
  const hull = convexHull(points);
  if (hull.length < 3) {
    const box = boundingBox(points);
    return { length: Math.max(box.width, box.height), width: Math.min(box.width, box.height), angle: 0 };
  }
  let best = { area: Infinity, length: 0, width: 0, angle: 0 };
  for (let i = 0; i < hull.length; i++) {
    const [x1, y1] = hull[i];
    const [x2, y2] = hull[(i + 1) % hull.length];
    const theta = Math.atan2(y2 - y1, x2 - x1);
    const cos = Math.cos(-theta), sin = Math.sin(-theta);
    const box = boundingBox(hull.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos] as Point));
    const area = box.width * box.height;
    if (area < best.area) {
      // angle of the LONG side, folded into (-90°, 90°]
      let angle = box.width >= box.height ? theta : theta + Math.PI / 2;
      while (angle > Math.PI / 2) angle -= Math.PI;
      while (angle <= -Math.PI / 2) angle += Math.PI;
      best = { area, length: Math.max(box.width, box.height), width: Math.min(box.width, box.height), angle };
    }
  }
  return { length: best.length, width: best.width, angle: best.angle };
}

/**
 * The drawing's own "level" direction. Most vehicles are drawn level (angle 0),
 * but a long drawing tilted up to 50° (a skateboard drawn diagonally) is
 * measured along its length, so "bottom" means "under the board".
 */
function drawingTilt(points: Point[]): number {
  const rect = minAreaRect(points);
  const elongated = rect.width > 0 && rect.length / rect.width >= 1.8;
  return elongated && Math.abs(rect.angle) <= (50 * Math.PI) / 180 ? rect.angle : 0;
}

/** Find the wheels in a drawing (strokes in canvas pixels). */
export function detectWheels(strokes: Stroke[]): Wheel[] {
  const paths = strokes.map(toPoints); // not filtered, so strokeIndex matches the input
  if (paths.filter((p) => p.length > 0).length < 2) return []; // one stroke: no separate body for wheels

  // "Reaching the bottom" is checked in two frames: as drawn (level) and along
  // the drawing's tilt (so a diagonal skateboard's wheels are "under the board").
  // A wheel passes if it reaches the bottom in either one.
  const all = paths.flat();
  const tilt = drawingTilt(all);
  const frames = (tilt === 0 ? [0] : [0, tilt]).map((angle) => {
    const cos = Math.cos(-angle), sin = Math.sin(-angle);
    const rotate = (p: Point): Point => [p[0] * cos - p[1] * sin, p[0] * sin + p[1] * cos];
    return { rotate, box: boundingBox(all.map(rotate)) };
  });
  const level = frames[frames.length - 1].rotate; // the drawing's own direction, for ordering
  const drawingBox = boundingBox(all);
  const drawingArea = Math.max(drawingBox.width * drawingBox.height, 1);

  const candidates: Wheel[] = [];
  paths.forEach((points, i) => {
    if (points.length < 5) return;
    const loop = closeLoop(points);
    if (loop && roundness(simplify([...loop, loop[0]], 1.5).slice(0, -1)) < MIN_LOOP_ROUNDNESS) return;
    const fit = fitCircle(loop ?? points);
    if (!fit) return;
    if (fit.radius < MIN_WHEEL_RADIUS_PX) return;
    if (fit.error > MAX_FIT_ERROR) return; // not round: a scribble, a squiggle
    if (fit.arcDegrees < MIN_ARC_DEGREES) return; // just a curve or a line

    const reachesBottom = frames.some(({ rotate, box: d }) => {
      const lowest = Math.max(...points.map((p) => rotate(p)[1]));
      return (lowest - d.minY) / Math.max(d.height, 1) >= MIN_BOTTOM_REACH;
    });
    if (!reachesBottom) return; // doesn't reach the ground: a window, a roof, a decoration
    const box = boundingBox(points);
    if ((box.width * box.height) / drawingArea > MAX_WHEEL_SHARE) return; // it's the body, not a wheel

    candidates.push({
      strokeIndex: i,
      center: fit.center,
      radius: fit.radius,
      lumpiness: fit.error,
      arcDegrees: fit.arcDegrees,
      closed: loop !== null,
      outline: loop ?? points,
    });
  });

  // A smaller circle inside a bigger one is a hubcap: keep only the outer wheel
  const wheels = candidates.filter(
    (w) => !candidates.some((other) => other !== w && other.radius > w.radius
      && distance(other.center, w.center) < other.radius),
  );
  return wheels.sort((a, b) => level(a.center)[0] - level(b.center)[0]); // back to front along the drawing
}

/**
 * Long and flat, like a skateboard deck, measured at any angle (unlike a cup or a box).
 * Wheels are left out, since a big wheel under a board makes the whole drawing look taller.
 */
export function looksLikeBoard(strokes: Stroke[], minAspect = 2.2): boolean {
  const wheelStrokes = new Set(detectWheels(strokes).map((w) => w.strokeIndex));
  const all = strokes.filter((_, i) => !wheelStrokes.has(i)).flatMap(toPoints);
  if (all.length < 2) return false;
  const rect = minAreaRect(all);
  return rect.width > 0 && rect.length / rect.width >= minAspect;
}
