/**
 * The player's own strokes, attached to the physics bodies they became, so the
 * game can show THE DRAWING moving (not the engine's simplified shapes).
 *
 * Each body keeps its strokes in its own local coordinates (metres around the
 * body's origin, before any rotation). Drawing a frame is then just: move to the
 * body's position, turn by its angle, draw the strokes. A wheel keeps its own
 * stroke, so it visibly rolls; a helicopter's rotor keeps its strokes, so it spins.
 *
 * Kept in a WeakMap rather than in the body's userData: the physics code doesn't
 * need to know about drawing, and sketches disappear with their bodies.
 */
import { Vec2, type Body } from "planck";
import type { Stroke } from "../ml/render";
import type { RotorPart } from "../physics/flying";
import { boundingBox, closeLoop, signedArea, type Point } from "../physics/geometry";
import type { Wheel } from "../physics/parts";
import type { Vehicle } from "../physics/vehicle";
import { toMeters } from "../physics/units";

export interface SketchLine {
  points: Point[]; // local metres
  closed: boolean; // a loop (drawn joined up) or an open line
}

export interface Sketch {
  lines: SketchLine[];
  seed: number; // fixed "random" seed, so the sketchy lines don't wobble every frame
}

const sketches = new WeakMap<Body, Sketch>();

export function getSketch(body: Body): Sketch | undefined {
  return sketches.get(body);
}

const toPoints = ([xs, ys]: Stroke): Point[] =>
  xs.slice(0, Math.min(xs.length, ys.length)).map((x, i) => [x, ys[i]] as Point);

const MIN_LOOP_FILL = 0.15; // a real loop covers at least 15% of its box (a circle 79%, a line 0%)

/**
 * The stroke as a closed loop, or null if it's an open line. closeLoop() can turn a
 * short straight line into a "loop" with no area (it folds back on itself), which
 * would draw as nothing, so a loop must also enclose a real area.
 */
function asLoop(points: Point[]): Point[] | null {
  const loop = points.length >= 3 ? closeLoop(points) : null;
  if (!loop) return null;
  const box = boundingBox(points);
  return Math.abs(signedArea(loop)) >= MIN_LOOP_FILL * box.width * box.height ? loop : null;
}

/** A stable number from the strokes: the same drawing always looks the same, even after Reset. */
export function strokeSeed(strokes: Stroke[]): number {
  let hash = 17;
  for (const [xs, ys] of strokes) {
    for (let i = 0; i < xs.length; i++) hash = (hash * 31 + xs[i] * 7 + ys[i]) % 2147483647;
  }
  return Math.max(1, hash);
}

/**
 * Attach drawn strokes (canvas pixels) to a body. Call it right after the body is
 * created, before the simulation moves it, so the strokes line up with where they
 * were drawn.
 */
export function sketchBody(body: Body, strokes: Stroke[]): Sketch {
  const lines = strokes.map(toPoints).filter((p) => p.length > 0).map((points) => {
    const loop = asLoop(points);
    const local = (loop ?? points).map(([x, y]) => {
      const p = body.getLocalPoint(new Vec2(toMeters(x), toMeters(y)));
      return [p.x, p.y] as Point;
    });
    return { points: local, closed: loop !== null };
  });
  const sketch: Sketch = { lines, seed: strokeSeed(strokes) };
  sketches.set(body, sketch);
  return sketch;
}

/** A vehicle: the body's strokes go on the chassis, each wheel's stroke on its own wheel. */
export function sketchVehicle(vehicle: Vehicle, strokes: Stroke[], wheels: Wheel[]): void {
  const wheelStrokes = new Set(wheels.map((w) => w.strokeIndex));
  sketchBody(vehicle.chassis, strokes.filter((_, i) => !wheelStrokes.has(i)));
  vehicle.wheels.forEach((body, i) => sketchBody(body, [strokes[wheels[i].strokeIndex]]));
}

/**
 * A helicopter: the rotor's strokes go on the rotor body (joined to the cabin), so
 * they spin; everything else goes on the cabin.
 */
export function sketchHelicopter(cabin: Body, strokes: Stroke[]): void {
  let rotorStrokes: number[] = [];
  for (let edge = cabin.getJointList(); edge; edge = edge.next) {
    const part = edge.other?.getUserData() as RotorPart | null;
    if (edge.other && part?.part === "rotor") {
      rotorStrokes = part.strokeIndices;
      sketchBody(edge.other, rotorStrokes.map((i) => strokes[i]));
    }
  }
  sketchBody(cabin, strokes.filter((_, i) => !rotorStrokes.includes(i)));
}

/** Where a sketch's points are in the world right now (metres): for tests and hit checks. */
export function sketchInWorld(body: Body, sketch: Sketch): Point[][] {
  return sketch.lines.map((line) => line.points.map(([x, y]) => {
    const p = body.getWorldPoint(new Vec2(x, y));
    return [p.x, p.y] as Point;
  }));
}
