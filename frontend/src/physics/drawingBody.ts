/**
 * Turns a player's drawing (strokes in canvas pixels) into one physics body.
 *
 * Each stroke becomes solid shapes ("fixtures") attached to the same body:
 *   - a closed loop (car body, wheel, balloon) becomes a FILLED shape. Physics
 *     engines only handle convex shapes, so a concave loop is split into
 *     convex pieces with poly-decomp.
 *   - an open line (an antenna, a parachute string, a messy loop that crosses
 *     itself) becomes a THICK LINE: a chain of thin boxes along the stroke.
 *   - a single dot becomes a small circle.
 *
 * Static drawings (ramps, ground the player draws) become fixed lines instead.
 */
import { decomp, isSimple, makeCCW, quickDecomp, removeCollinearPoints, removeDuplicatePoints } from "poly-decomp-es";
import { Box, Chain, Circle, Polygon, Settings, Vec2, type Body, type Shape, type World } from "planck";
import { boundingBox, isClosed, signedArea, simplify, type Point } from "./geometry";
import { MATERIALS, type Material } from "./scene";
import type { Stroke } from "../ml/render";
import { toMeters } from "./units";

export const SIMPLIFY_TOLERANCE_PX = 2; // drop points closer than this to the stroke's shape
export const LINE_THICKNESS_M = 0.12; // thickness of open strokes (about 5 px)
const MIN_AREA_M2 = 0.01; // pieces smaller than this are dropped (too thin to simulate well)

export interface DrawingInfo {
  label: string; // what the classifier thinks it is
}

/** Stroke [xs, ys] in pixels -> list of points in pixels. */
function toPoints([xs, ys]: Stroke): Point[] {
  const n = Math.min(xs.length, ys.length);
  const points: Point[] = [];
  for (let i = 0; i < n; i++) points.push([xs[i], ys[i]]);
  return points;
}

/** Drop points closer than minDist to the previous one (the engine rejects near-duplicate points). */
function dedupe(points: Point[], minDist: number): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= minDist) out.push(p);
  }
  return out;
}

/** Split a convex polygon into pieces with at most maxPolygonVertices points (a fan from vertex 0). */
function limitVertices(convex: Point[]): Point[][] {
  const max = Settings.maxPolygonVertices;
  if (convex.length <= max) return [convex];
  const pieces: Point[][] = [];
  for (let start = 1; start < convex.length - 1; start += max - 2) {
    pieces.push([convex[0], ...convex.slice(start, Math.min(start + max - 1, convex.length))]);
  }
  return pieces;
}

/** Shapes for a filled closed loop, or null if it can't be filled (crosses itself, too thin). */
function filledShapes(loop: Point[]): Shape[] | null {
  const polygon = loop.map(([x, y]) => [x, y] as Point);
  if (polygon.length > 1 && polygon[0][0] === polygon.at(-1)![0] && polygon[0][1] === polygon.at(-1)![1]) {
    polygon.pop(); // the closing point is implied
  }
  removeDuplicatePoints(polygon, 1e-4);
  removeCollinearPoints(polygon, 0.02);
  if (polygon.length < 3 || Math.abs(signedArea(polygon)) < MIN_AREA_M2) return null;
  if (!isSimple(polygon)) return null; // crosses itself: treat as a line instead

  makeCCW(polygon); // poly-decomp needs a consistent winding direction
  let pieces = quickDecomp(polygon);
  if (!pieces.length) pieces = decomp(polygon) || [];
  if (!pieces.length) return null;

  const shapes: Shape[] = [];
  for (const piece of pieces) {
    if (Math.abs(signedArea(piece)) < MIN_AREA_M2 / 10) continue; // sliver
    for (const part of limitVertices(piece)) {
      if (part.length >= 3) shapes.push(new Polygon(part.map(([x, y]) => new Vec2(x, y))));
    }
  }
  return shapes.length ? shapes : null;
}

/** Shapes for an open stroke: a thin box along each segment. */
function lineShapes(points: Point[], thickness = LINE_THICKNESS_M): Shape[] {
  if (points.length === 1) return [new Circle(new Vec2(points[0][0], points[0][1]), thickness)];
  const shapes: Shape[] = [];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i - 1];
    const [x2, y2] = points[i];
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (length < 1e-3) continue;
    // Extend each box by half the thickness at both ends so the joints have no gaps
    shapes.push(new Box(length / 2 + thickness / 2, thickness / 2,
      new Vec2((x1 + x2) / 2, (y1 + y2) / 2), Math.atan2(y2 - y1, x2 - x1)));
  }
  return shapes;
}

/**
 * Create one body from a drawing. Returns null if nothing usable was drawn.
 * The body's origin is the center of the drawing's bounding box, so it rotates naturally.
 */
export function addDrawingBody(world: World, strokes: Stroke[], info: DrawingInfo,
  options: { isStatic?: boolean; material?: Material } = {}): Body | null {
  const strokesPx = strokes.map(toPoints).filter((p) => p.length > 0);
  if (strokesPx.length === 0) return null;

  const box = boundingBox(strokesPx.flat());
  const cx = toMeters(box.minX + box.width / 2);
  const cy = toMeters(box.minY + box.height / 2);
  // Simplify in pixels (where the tolerance means something on screen), then convert to metres around the center
  const local = strokesPx.map((points) =>
    dedupe(
      simplify(points, SIMPLIFY_TOLERANCE_PX).map(([x, y]) => [toMeters(x) - cx, toMeters(y) - cy] as Point),
      Settings.linearSlop * 2,
    ),
  );

  const body = options.isStatic
    ? world.createBody({ position: new Vec2(cx, cy) })
    : world.createDynamicBody({ position: new Vec2(cx, cy) });
  body.setUserData(info);
  const material = options.material ?? (options.isStatic ? MATERIALS.ground : MATERIALS.wood);

  let fixtures = 0;
  local.forEach((points, i) => {
    let shapes: Shape[];
    if (options.isStatic) {
      // Ramps and ground: follow the stroke exactly as a fixed line
      shapes = points.length > 1
        ? [new Chain(points.map(([x, y]) => new Vec2(x, y)), false)]
        : lineShapes(points);
    } else {
      shapes = (isClosed(strokesPx[i]) && filledShapes(points)) || lineShapes(points);
    }
    for (const shape of shapes) {
      body.createFixture(shape, material);
      fixtures++;
    }
  });

  if (fixtures === 0) {
    world.destroyBody(body);
    return null;
  }
  return body;
}
