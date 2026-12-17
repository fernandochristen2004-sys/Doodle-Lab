/**
 * Small geometry helpers for turning hand-drawn strokes into shapes.
 * A point is [x, y]; a path is a list of points.
 */
export type Point = [number, number];

export function distance(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export function pathLength(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distance(points[i - 1], points[i]);
  return total;
}

/** Signed area (shoelace formula). The sign tells the winding direction. */
export function signedArea(polygon: Point[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

export function boundingBox(points: Point[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * Ramer-Douglas-Peucker simplification: keeps the points that matter for the
 * shape and drops the rest. A hand-drawn stroke can have hundreds of points;
 * after simplifying with a 2 px tolerance it usually has 5-30, which the
 * physics engine handles much better. (Quick, Draw! simplified its data the same way.)
 */
export function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2) return points.slice();
  let maxDist = 0;
  let index = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToSegment(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist <= tolerance) return [first, last];
  const left = simplify(points.slice(0, index + 1), tolerance);
  const right = simplify(points.slice(index), tolerance);
  return [...left.slice(0, -1), ...right];
}

/**
 * Is this stroke a closed loop (like a wheel or a car body), not an open line?
 * The gap between its ends must be small compared to the stroke's size,
 * because kids rarely close shapes perfectly.
 */
export function isClosed(points: Point[]): boolean {
  if (points.length < 4) return false;
  const gap = distance(points[0], points[points.length - 1]);
  const box = boundingBox(points);
  const size = Math.max(box.width, box.height);
  return size > 0 && gap <= Math.max(10, 0.2 * size);
}

/**
 * Does a drawing look like a ramp: one open, long, fairly straight stroke?
 * Used together with the classifier's "line" label, because the classifier
 * can't see size (every drawing is scaled up to fill its 28x28 image), so a
 * tiny scribble can also be called "line".
 */
export function isLineLike(strokes: Point[][], minLengthPx = 40): boolean {
  if (strokes.length !== 1) return false;
  const points = strokes[0];
  if (points.length < 2 || isClosed(points)) return false;
  const straightDistance = distance(points[0], points[points.length - 1]);
  if (straightDistance < minLengthPx) return false;
  // Nearly straight: my hand-drawn lines were 1.01-1.13x longer than the straight distance
  // between their ends. A hump or hill is ~1.3x or more, and isn't a ramp.
  return pathLength(points) <= 1.2 * straightDistance;
}

/** The point on segment a-b closest to p. */
export function closestPointOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return [a[0], a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return [a[0] + t * dx, a[1] + t * dy];
}

/**
 * Turn a stroke that comes back to where it started into a clean closed loop,
 * or return null if it doesn't come back (a "C", a line).
 *
 * Kids rarely close shapes exactly: they stop a little short of the start, or
 * draw PAST it (crossing the first edge, or running along it). So instead of
 * only comparing the two end points, this looks along the last third of the
 * stroke for the place that comes closest to the starting point and cuts the
 * stroke there, which drops any overshoot. Then it does the same for the
 * beginning, in case the stroke started past where it ends.
 */
export function closeLoop(points: Point[], minGap = 10): Point[] | null {
  if (points.length < 4) return null;
  const box = boundingBox(points);
  const maxGap = Math.max(minGap, 0.2 * Math.max(box.width, box.height));

  const cutEnd = (pts: Point[]): Point[] | null => {
    const n = pts.length;
    const from = Math.max(1, Math.floor(n * 0.66) - 1); // segments in the last third
    let best = -1;
    let bestPoint: Point = pts[n - 1];
    let bestDist = Infinity;
    for (let i = from; i < n - 1; i++) {
      const q = closestPointOnSegment(pts[0], pts[i], pts[i + 1]);
      const d = distance(q, pts[0]);
      if (d < bestDist - 1e-9) {
        bestDist = d;
        best = i;
        bestPoint = q;
      }
    }
    if (best < 0 || bestDist > maxGap) return null; // never comes back to the start
    return [...pts.slice(0, best + 1), bestPoint];
  };

  const endCut = cutEnd(points);
  if (!endCut) return null;
  // Same for the beginning: run the stroke backwards and cut where it meets the (new) end
  const bothCut = cutEnd(endCut.slice().reverse());
  const loop = (bothCut ?? endCut.slice().reverse()).reverse();
  return loop.length >= 3 ? loop : null;
}

/** Convex hull (Andrew's monotone chain): the outline a rubber band would make around the points. */
export function convexHull(points: Point[]): Point[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length <= 2) return pts;
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (const p of pts.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
