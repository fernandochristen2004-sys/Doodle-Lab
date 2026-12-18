/**
 * Springs: a drawn zigzag becomes a springy pad that launches whatever lands on it.
 *
 * "Parts matter": MORE ZIGZAG POINTS and a TALLER zigzag launch harder, like a real
 * spring with more coils or more room to squash.
 *
 * A spring stays exactly where it was drawn (like a ramp), so players can put one
 * at the bottom of a ramp or under a falling ball. Its pad is the zigzag's tightest
 * rectangle (at any angle). It launches straight up from a level pad, unless it's a
 * long flat zigzag clearly drawn on a slant: then the pad tilts with it and it
 * launches at an angle, like a tilted trampoline.
 */
import { Box, Vec2, type Body, type Contact } from "planck";
import type { Stroke } from "../ml/render";
import type { DrawingInfo } from "./drawingBody";
import { boundingBox, simplify, type Point } from "./geometry";
import { minAreaRect } from "./parts";
import { MATERIALS } from "./scene";
import { TIME_STEP, type Simulation } from "./simulation";
import { toMeters } from "./units";

// Launch speed = BASE + PER_CORNER x corners + PER_METER x height, between MIN and MAX (m/s).
// A typical zigzag (6 corners, 1.25 m tall) launches at ~10.7 m/s: about 5.7 m high.
export const SPRING_BASE_SPEED = 4;
export const SPRING_PER_CORNER = 0.6;
export const SPRING_PER_METER = 2.5;
export const SPRING_MIN_SPEED = 4;
export const SPRING_MAX_SPEED = 16; // about 12.8 m high: the level is 11.25 m tall
const CORNER_HYSTERESIS = 0.3; // a corner counts if the line turns back by 30% of the zigzag's height
const RELAUNCH_SECONDS = 0.3; // one launch per landing, not one per step of contact
// A spring only launches at an angle when the tilt is clearly on purpose: a long, flat
// zigzag (at least 2.5x longer than tall) drawn 20° to 35° off level, like a trampoline
// on a slope. Hand-drawn zigzags drift (one of mine slopes 17° by accident), and a
// steeper one is more likely a coil drawn diagonally. A spring launching sideways by
// surprise would just feel broken.
const MIN_TILT_ASPECT = 2.5;
const MIN_TILT_DEGREES = 20;
const MAX_TILT_DEGREES = 35;

export interface SpringShape {
  center: Point; // pixels
  length: number; // pixels, along the long side
  width: number; // pixels, along the short side
  angle: number; // radians, of the long side
  corners: number; // zigzag points (turns)
  direction: Point; // launch direction (unit vector, y down: [0, -1] is straight up)
  height: number; // pixels: the spring's size in the launch direction ("how tall")
}

export interface SpringPart {
  part: "spring";
  launchSpeed: number; // m/s
  direction: Point;
  corners: number;
}

const toPoints = ([xs, ys]: Stroke): Point[] =>
  xs.slice(0, Math.min(xs.length, ys.length)).map((x, i) => [x, ys[i]] as Point);

/**
 * Count the zigzag's corners: how often the line turns back across the spring.
 * Values are the points' positions across the long side; small wiggles (less than
 * 30% of the zigzag's height) are ignored, so a shaky hand doesn't add corners.
 */
export function countCorners(values: number[], height: number): number {
  if (values.length < 3 || height <= 0) return 0;
  const minTurn = CORNER_HYSTERESIS * height;
  let corners = 0;
  let direction = 0; // +1 rising, -1 falling, 0 not decided yet
  let extreme = values[0]; // the highest (rising) or lowest (falling) value since the last corner
  for (const v of values.slice(1)) {
    if (direction === 0) {
      if (Math.abs(v - extreme) >= minTurn) { direction = Math.sign(v - extreme); extreme = v; }
    } else if ((v - extreme) * direction > 0) {
      extreme = v; // still going the same way
    } else if (Math.abs(v - extreme) >= minTurn) {
      corners++; // turned back far enough: a corner
      direction = -direction;
      extreme = v;
    }
  }
  return corners;
}

/** Measure a drawn spring: its pad rectangle, corners, launch direction and height. */
export function analyzeSpring(strokes: Stroke[]): SpringShape | null {
  const paths = strokes.map(toPoints).filter((p) => p.length > 0);
  const all = paths.flat();
  if (all.length < 2) return null;
  const rect = minAreaRect(all);
  if (rect.length === 0) return null;

  // Rectangle center: rotate into the rectangle's frame, take the box center, rotate back
  const cos = Math.cos(rect.angle), sin = Math.sin(rect.angle);
  const along: Point = [cos, sin]; // the long side
  const across: Point = [-sin, cos]; // the short side
  const box = boundingBox(all.map(([x, y]) => [x * cos + y * sin, -x * sin + y * cos] as Point));
  const u = box.minX + box.width / 2, v = box.minY + box.height / 2;
  const center: Point = [u * cos - v * sin, u * sin + v * cos];

  // Corners: across the long side, along each stroke in drawing order
  const tolerance = Math.max(2, 0.03 * rect.length);
  const corners = paths.reduce((sum, p) => sum + countCorners(
    simplify(p, tolerance).map(([x, y]) => x * across[0] + y * across[1]), rect.width), 0);

  // Launch direction: whichever of the rectangle's four faces points most upward,
  // if the spring is clearly tilted on purpose; otherwise straight up
  const faces: { dir: Point; height: number }[] = [
    { dir: across, height: rect.width }, { dir: [-across[0], -across[1]], height: rect.width },
    { dir: along, height: rect.length }, { dir: [-along[0], -along[1]], height: rect.length },
  ];
  const up = faces.reduce((a, b) => (b.dir[1] < a.dir[1] ? b : a)); // most negative y = most upward
  const tiltDegrees = (Math.acos(Math.min(1, -up.dir[1])) * 180) / Math.PI;
  const longAndFlat = rect.width > 0 && rect.length / rect.width >= MIN_TILT_ASPECT;
  if (!longAndFlat || tiltDegrees < MIN_TILT_DEGREES || tiltDegrees > MAX_TILT_DEGREES) {
    // Launches straight up, so the pad is level too (the drawing's plain box): a messy
    // zigzag's slight drift shouldn't tilt the pad and make things land on a slope
    const level = boundingBox(all);
    return {
      center: [level.minX + level.width / 2, level.minY + level.height / 2],
      length: level.width, width: level.height, angle: 0, corners, direction: [0, -1], height: level.height,
    };
  }
  return { center, length: rect.length, width: rect.width, angle: rect.angle, corners, direction: up.dir, height: up.height };
}

/** How fast a spring launches things (m/s): more corners and taller = faster. */
export function springLaunchSpeed(corners: number, heightM: number): number {
  const speed = SPRING_BASE_SPEED + SPRING_PER_CORNER * corners + SPRING_PER_METER * heightM;
  return Math.min(SPRING_MAX_SPEED, Math.max(SPRING_MIN_SPEED, speed));
}

/** A body and everything joined to it (a car's wheels), so a vehicle is launched as one. */
function connected(body: Body): Body[] {
  const found = new Set<Body>([body]);
  const queue = [body];
  while (queue.length) {
    for (let edge = queue.pop()!.getJointList(); edge; edge = edge.next) {
      if (edge.other && !found.has(edge.other)) { found.add(edge.other); queue.push(edge.other); }
    }
  }
  return [...found];
}

export function addSpring(simulation: Simulation, strokes: Stroke[], info: DrawingInfo): Body | null {
  const shape = analyzeSpring(strokes);
  if (!shape) return null;
  const world = simulation.world;
  const center = new Vec2(toMeters(shape.center[0]), toMeters(shape.center[1]));
  const body = world.createBody({ position: center, angle: shape.angle }); // static: stays where drawn
  // Very thin zigzags still get a pad thick enough to land on
  const halfWidth = Math.max(toMeters(shape.width) / 2, 0.1);
  body.createFixture(new Box(toMeters(shape.length) / 2, halfWidth), MATERIALS.wood);

  const launchSpeed = springLaunchSpeed(shape.corners, toMeters(shape.height));
  const [dx, dy] = shape.direction;
  const part: SpringPart = { part: "spring", launchSpeed, direction: shape.direction, corners: shape.corners };
  body.setUserData({ ...info, ...part });

  // Contacts are noticed during a step, but velocities are changed before the next
  // one (in a controller), which keeps the engine's step undisturbed and deterministic.
  const toLaunch = new Set<Body>();
  const lastLaunch = new WeakMap<Body, number>();
  world.on("begin-contact", (contact: Contact) => {
    const a = contact.getFixtureA().getBody();
    const b = contact.getFixtureB().getBody();
    const other = a === body ? b : b === body ? a : null;
    if (!other || !other.isDynamic()) return;
    // Only things on the launching side: a balloon touching it from below isn't fired downwards
    const offset = other.getWorldCenter().clone().sub(center);
    if (offset.x * dx + offset.y * dy > 0) toLaunch.add(other);
  });
  simulation.addController((step) => {
    for (const hit of toLaunch) {
      const last = lastLaunch.get(hit);
      if (last !== undefined && (step - last) * TIME_STEP < RELAUNCH_SECONDS) continue;
      for (const b of connected(hit)) {
        lastLaunch.set(b, step);
        // Replace the speed along the launch direction; keep the sideways speed
        const v = b.getLinearVelocity();
        const along = v.x * dx + v.y * dy;
        b.setLinearVelocity(new Vec2(v.x + (launchSpeed - along) * dx, v.y + (launchSpeed - along) * dy));
        b.setAwake(true);
      }
    }
    toLaunch.clear();
  });
  return body;
}
