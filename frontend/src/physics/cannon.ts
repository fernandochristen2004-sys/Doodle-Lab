/**
 * Cannons: tap a drawn cannon while the game is playing and it fires a cannonball.
 *
 * "Parts matter":
 *   - The BARREL'S DIRECTION is the aim: the cannonball leaves along the barrel.
 *   - A LONGER BARREL FIRES FASTER, like a real cannon, where the longer barrel
 *     gives the gas more time to push the ball.
 *
 * A cannon stays exactly where it was drawn. If it fell and rolled, its aim would
 * change before the player could fire, and aiming is the whole point. Because it's
 * fixed, there's no recoil to simulate either.
 */
import { Circle, Vec2, type Body, type World } from "planck";
import type { Stroke } from "../ml/render";
import { addDrawingBody, type DrawingInfo } from "./drawingBody";
import { boundingBox, distance, type Point } from "./geometry";
import { minAreaRect } from "./parts";
import { TIME_STEP, type Simulation } from "./simulation";
import { toMeters } from "./units";

// Speed = BASE + PER_METER x barrel length, up to MAX (m/s). A 3 m barrel fires at 15 m/s,
// which at 45° would fly about 22 m: further than the 20 m wide level.
export const CANNON_BASE_SPEED = 6;
export const CANNON_PER_METER = 3;
export const CANNON_MAX_SPEED = 18;
const LEVEL_DEGREES = 10; // a barrel within 10° of level counts as level
const BALL_SHARE = 0.35; // cannonball radius = 35% of the barrel's width...
const MIN_BALL_RADIUS = 0.15; // ...but between 0.15 m
const MAX_BALL_RADIUS = 0.45; // and 0.45 m
const BALL_MATERIAL = { density: 2, friction: 0.5, restitution: 0.3 }; // heavy, a little bouncy
const RELOAD_SECONDS = 0.4; // fastest firing: 2.5 shots per second
export const MAX_CANNONBALLS = 12; // per cannon: the oldest disappears after that
const NO_COLLISION_GROUP = -1; // fixtures in the same negative group never touch each other
export const TAP_MARGIN_M = 0.4; // taps this close to the cannon count, since small fingers miss

export interface Barrel {
  breech: Point; // the closed back end (pixels)
  muzzle: Point; // the open end the ball comes out of (pixels)
  length: number; // pixels
  width: number; // pixels
}

export interface CannonPart {
  part: "cannon";
  muzzle: Point; // metres (the cannon never moves)
  direction: Point; // unit vector of the aim (y down: [1, -1]/√2 is up and to the right)
  speed: number; // m/s
  ballRadius: number; // metres
  balls: Body[]; // cannonballs in the air, oldest first
  lastShot: number; // step number of the last shot (-Infinity before the first)
  box: [number, number, number, number]; // the drawing's box in metres (minX, minY, maxX, maxY), for taps
}

const toPoints = ([xs, ys]: Stroke): Point[] =>
  xs.slice(0, Math.min(xs.length, ys.length)).map((x, i) => [x, ys[i]] as Point);

const mean = (points: Point[]): Point =>
  [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];

/**
 * Find the barrel: the stroke that reaches furthest (the longest minimum-area
 * rectangle). Wheels, smoke and decorations are shorter.
 *
 * Which end fires? Kids draw cannons pointing UP, so on a tilted barrel the higher
 * end is the muzzle (true for all 5 of my drawings). A level barrel uses the wheels
 * or base instead: whatever is drawn below the barrel sits under the back end, so
 * the muzzle is the end further from it. With nothing below, it fires to the right.
 */
export function findBarrel(strokes: Stroke[]): Barrel | null {
  const paths = strokes.map(toPoints).filter((p) => p.length > 1);
  if (paths.length === 0) return null;
  const rects = paths.map((p) => minAreaRect(p));
  const index = rects.reduce((best, r, i) => (r.length > rects[best].length ? i : best), 0);
  const rect = rects[index];
  if (rect.length === 0) return null;

  // The barrel's two ends: its center plus/minus half its length along its angle
  const center = mean(paths[index]);
  const along: Point = [Math.cos(rect.angle), Math.sin(rect.angle)];
  const project = (p: Point) => (p[0] - center[0]) * along[0] + (p[1] - center[1]) * along[1];
  const ts = paths[index].map(project);
  const lo = Math.min(...ts), hi = Math.max(...ts);
  const endA: Point = [center[0] + along[0] * lo, center[1] + along[1] * lo];
  const endB: Point = [center[0] + along[0] * hi, center[1] + along[1] * hi];

  let muzzle: Point, breech: Point;
  if (Math.abs(rect.angle) > (LEVEL_DEGREES * Math.PI) / 180) {
    [muzzle, breech] = endA[1] < endB[1] ? [endA, endB] : [endB, endA]; // higher end (smaller y) fires
  } else {
    const below = paths.filter((_, i) => i !== index).map(mean).filter((c) => c[1] > center[1]);
    if (below.length > 0) {
      const base = mean(below);
      [muzzle, breech] = distance(endA, base) > distance(endB, base) ? [endA, endB] : [endB, endA];
    } else {
      [muzzle, breech] = endA[0] > endB[0] ? [endA, endB] : [endB, endA]; // rightmost end
    }
  }
  return { breech, muzzle, length: hi - lo, width: rect.width };
}

/** How fast a barrel of this length fires (m/s): longer = faster. */
export function cannonSpeed(barrelLengthM: number): number {
  return Math.min(CANNON_MAX_SPEED, CANNON_BASE_SPEED + CANNON_PER_METER * barrelLengthM);
}

export function addCannon(simulation: Simulation, strokes: Stroke[], info: DrawingInfo): Body | null {
  const barrel = findBarrel(strokes);
  const body = addDrawingBody(simulation.world, strokes, info, { isStatic: true });
  if (!body || !barrel) return body;
  // Cannonballs start inside the barrel's mouth, so they must pass through the cannon itself
  for (let f = body.getFixtureList(); f; f = f.getNext()) f.setFilterGroupIndex(NO_COLLISION_GROUP);

  const length = Math.max(distance(barrel.muzzle, barrel.breech), 1e-6);
  const part: CannonPart = {
    part: "cannon",
    muzzle: [toMeters(barrel.muzzle[0]), toMeters(barrel.muzzle[1])],
    direction: [(barrel.muzzle[0] - barrel.breech[0]) / length, (barrel.muzzle[1] - barrel.breech[1]) / length],
    speed: cannonSpeed(toMeters(barrel.length)),
    ballRadius: Math.min(MAX_BALL_RADIUS, Math.max(MIN_BALL_RADIUS, toMeters(barrel.width) * BALL_SHARE)),
    balls: [],
    lastShot: -Infinity,
    box: drawingBox(strokes),
  };
  body.setUserData({ ...info, ...part });
  return body;
}

function drawingBox(strokes: Stroke[]): [number, number, number, number] {
  const b = boundingBox(strokes.flatMap(toPoints));
  return [toMeters(b.minX), toMeters(b.minY), toMeters(b.minX + b.width), toMeters(b.minY + b.height)];
}

/** Fire one cannonball. Returns it, or null while reloading (or if this isn't a cannon). */
export function fireCannon(simulation: Simulation, cannon: Body): Body | null {
  const part = cannon.getUserData() as CannonPart | null;
  if (part?.part !== "cannon") return null;
  const step = simulation.stepCount;
  if ((step - part.lastShot) * TIME_STEP < RELOAD_SECONDS) return null;
  part.lastShot = step;

  const world = simulation.world;
  const [mx, my] = part.muzzle;
  const [dx, dy] = part.direction;
  const ball = world.createDynamicBody({
    position: new Vec2(mx, my),
    linearVelocity: new Vec2(dx * part.speed, dy * part.speed),
    bullet: true, // fast and small: checked continuously so it can't skip through thin ramps
  });
  ball.createFixture(new Circle(part.ballRadius), { ...BALL_MATERIAL, filterGroupIndex: NO_COLLISION_GROUP });
  ball.setUserData({ part: "cannonball" });

  part.balls.push(ball);
  while (part.balls.length > MAX_CANNONBALLS) world.destroyBody(part.balls.shift()!);
  return ball;
}

/** The cannon at (or very near) a tapped point in metres, or null. The nearest wins. */
export function cannonAt(world: World, x: number, y: number): Body | null {
  let best: Body | null = null;
  let bestDistance = Infinity;
  for (let body = world.getBodyList(); body; body = body.getNext()) {
    const part = body.getUserData() as CannonPart | null;
    if (part?.part !== "cannon") continue;
    const [minX, minY, maxX, maxY] = part.box;
    // Distance from the tap to the cannon's box (0 if inside it)
    const d = Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minY - y, 0, y - maxY));
    if (d <= TAP_MARGIN_M && d < bestDistance) { best = body; bestDistance = d; }
  }
  return best;
}
