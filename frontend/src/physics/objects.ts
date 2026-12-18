/**
 * Objects that aren't vehicles: balls, hot air balloons and parachutes.
 *
 * "Parts matter" again, with forces instead of wheels:
 *   - BALL: a drawn circle becomes a true circle (it rolls smoothly) made of
 *     bouncy rubber. Bigger balls are heavier, so they push smaller things away.
 *   - BALLOON: lifted upward at the center of its envelope (the big loop).
 *     A BIGGER ENVELOPE LIFTS MORE STRONGLY (see balloonLift for why).
 *   - PARACHUTE: air drag on the canopy (the top part) slows its fall.
 *     A WIDER CANOPY FALLS MORE SLOWLY (see parachuteDrag).
 *
 * Forces are applied by per-step controllers that depend only on the step
 * number and the world, so the simulation stays deterministic.
 */
import { Circle, Vec2, type Body } from "planck";
import type { Stroke } from "../ml/render";
import { addDrawingBody, MIN_DRAWING_SIZE_PX, type DrawingInfo } from "./drawingBody";
import { boundingBox, closeLoop, convexHull, signedArea, type Point } from "./geometry";
import { fitCircle, polygonCentroid } from "./parts";
import { MATERIALS, type Material } from "./scene";
import { GRAVITY, TIME_STEP, type Simulation } from "./simulation";
import { toMeters } from "./units";

// Ball
export const BALL_MATERIAL: Material = MATERIALS.rubber; // bounces back 60% of its speed
const MAX_BALL_FIT_ERROR = 0.25; // rounder than this: use the fitted circle; otherwise the drawing's box

// Balloon
export const BALLOON_DENSITY = 0.3; // fabric and a basket: much lighter than wood (1)
// Lift = weight x (1 + LIFT_GROWTH x envelope size in metres): an envelope 2 m across
// lifts 1.3x its weight, 4 m lifts 1.6x. With air drag, that's a steady rise of about
// 1 m/s for a small balloon and 2 m/s for a big one. (First try, 0.25 with drag 2: my
// drawn balloons shot up at 4-6 m/s and hit the ceiling in 2 seconds.)
export const LIFT_GROWTH = 0.15;
const BALLOON_AIR_DRAG = 3; // linear damping: caps the rising speed
const FLOATING_ANGULAR_DAMPING = 3; // balloons and parachutes swing gently, then settle upright

// Parachute
// Drag acceleration = PARACHUTE_DRAG x canopy width² x speed². Terminal (steady) falling
// speed: about 3 m/s for a 1.5 m canopy, 1.5 m/s for 3 m, under 1 m/s for 5 m.
export const PARACHUTE_DRAG = 0.5;
const CANOPY_SHARE = 0.5; // the canopy is the top half of the drawing
const SWAY = 0.8; // sideways push while falling (m/s²), like a leaf drifting
const SWAY_PERIOD = 3; // seconds for one drift left and right
const FALLING_SPEED = 0.3; // m/s: slower than this, it has landed, so no drifting

export type FloatingKind = "balloon" | "parachute";

export interface FloatingPart {
  part: FloatingKind;
  sizeM: number; // envelope size (balloon) or canopy width (parachute), metres
}

const toPoints = ([xs, ys]: Stroke): Point[] =>
  xs.slice(0, Math.min(xs.length, ys.length)).map((x, i) => [x, ys[i]] as Point);

/** Where a pixel point on the drawing sits on the body, in the body's own coordinates. */
function localPoint(body: Body, [x, y]: Point): Vec2 {
  return body.getLocalPoint(new Vec2(toMeters(x), toMeters(y)));
}

// ---------------------------------------------------------------- ball

/**
 * The ball's circle in pixels: a circle fitted to the biggest stroke (the outline).
 * Patterns drawn inside (a soccer ball's patches) are ignored. If the outline isn't
 * round enough to trust the fit, the whole drawing's box is used instead.
 */
export function ballCircle(strokes: Stroke[]): { center: Point; radius: number } | null {
  const paths = strokes.map(toPoints).filter((p) => p.length > 0);
  if (paths.length === 0) return null;
  const sizeOf = (p: Point[]) => { const b = boundingBox(p); return b.width * b.height; };
  const outline = paths.reduce((a, b) => (sizeOf(b) > sizeOf(a) ? b : a));
  const fit = fitCircle(outline);
  if (fit && fit.error <= MAX_BALL_FIT_ERROR && fit.arcDegrees >= 270) return { center: fit.center, radius: fit.radius };
  const box = boundingBox(paths.flat());
  return { center: [box.minX + box.width / 2, box.minY + box.height / 2], radius: (box.width + box.height) / 4 };
}

/** A drawn ball: one true circle of bouncy rubber, so it rolls smoothly down ramps. */
export function addDrawnBall(simulation: Simulation, strokes: Stroke[], info: DrawingInfo): Body | null {
  const circle = ballCircle(strokes);
  if (!circle || circle.radius * 2 < MIN_DRAWING_SIZE_PX) return null; // too small: an accidental mark
  const body = simulation.world.createDynamicBody({
    position: new Vec2(toMeters(circle.center[0]), toMeters(circle.center[1])),
  });
  body.setUserData(info);
  body.createFixture(new Circle(toMeters(circle.radius)), BALL_MATERIAL);
  return body;
}

// ---------------------------------------------------------------- balloon

/**
 * The balloon's envelope: the biggest closed loop in the drawing (not the basket or
 * the strings). If nothing is closed, the outline of the whole drawing.
 * Returns its center and size (square root of its area) in pixels.
 */
export function balloonEnvelope(strokes: Stroke[]): { center: Point; size: number } | null {
  const paths = strokes.map(toPoints).filter((p) => p.length > 0);
  if (paths.length === 0) return null;
  let best: Point[] | null = null;
  let bestArea = 0;
  for (const path of paths) {
    const loop = closeLoop(path);
    if (!loop) continue;
    const area = Math.abs(signedArea(loop));
    if (area > bestArea) { best = loop; bestArea = area; }
  }
  if (!best) {
    best = convexHull(paths.flat());
    bestArea = Math.abs(signedArea(best));
  }
  if (best.length < 3 || bestArea === 0) return null;
  return { center: polygonCentroid(best), size: Math.sqrt(bestArea) };
}

/**
 * Upward lift force (newtons) for a balloon of this weight and envelope size.
 *
 * Why bigger lifts more strongly: a real balloon's lift comes from the hot air
 * INSIDE it, which grows with its volume (size³), while the fabric's weight grows
 * with its surface (size²). So lift per kilogram grows in step with size: double
 * the size, double the extra lift. Our 2D bodies already weigh in proportion to
 * their area, so we add lift in proportion to size on top of the weight.
 */
export function balloonLift(weight: number, envelopeSizeM: number): number {
  return weight * (1 + LIFT_GROWTH * envelopeSizeM);
}

export function addBalloon(simulation: Simulation, strokes: Stroke[], info: DrawingInfo): Body | null {
  const envelope = balloonEnvelope(strokes);
  const body = addDrawingBody(simulation.world, strokes, info, {
    material: { ...MATERIALS.wood, density: BALLOON_DENSITY },
  });
  if (!body || !envelope) return body;
  const sizeM = toMeters(envelope.size);
  body.setLinearDamping(BALLOON_AIR_DRAG);
  body.setAngularDamping(FLOATING_ANGULAR_DAMPING);
  body.setSleepingAllowed(false); // keeps floating even when it seems to be at rest
  const part: FloatingPart = { part: "balloon", sizeM };
  body.setUserData({ ...info, ...part });

  // Lift pushes at the envelope's center, ABOVE the basket: like a pendulum hanging
  // from that point, the balloon turns itself upright.
  const liftPoint = localPoint(body, envelope.center);
  simulation.addController(() => {
    const lift = balloonLift(body.getMass() * GRAVITY, sizeM);
    body.applyForce(new Vec2(0, -lift), body.getWorldPoint(liftPoint), true); // -y is up
  });
  return body;
}

// ---------------------------------------------------------------- parachute

/**
 * The parachute's canopy: the top half of the drawing. Its width is how wide that
 * part is; its center is where air drag acts. Returned in pixels.
 */
export function parachuteCanopy(strokes: Stroke[]): { center: Point; width: number } | null {
  const points = strokes.flatMap(toPoints);
  if (points.length === 0) return null;
  const box = boundingBox(points);
  const top = points.filter(([, y]) => y <= box.minY + box.height * CANOPY_SHARE);
  const canopyBox = boundingBox(top);
  const meanY = top.reduce((s, p) => s + p[1], 0) / top.length;
  return { center: [canopyBox.minX + canopyBox.width / 2, meanY], width: canopyBox.width };
}

/**
 * Air drag on a parachute, as an acceleration (m/s²) against its motion.
 *
 * Why wider falls more slowly: a canopy is round, so the area pushing against the
 * air grows with width². Drag also grows with speed², so the parachute speeds up
 * until drag equals gravity: terminal speed = √(g / (k · width²)) = √(g/k) / width.
 * Double the width, half the speed. We treat drag per kilogram because a real
 * parachute's weight is mostly what hangs below it, not the fabric.
 */
export function parachuteDrag(canopyWidthM: number, speed: number): number {
  return PARACHUTE_DRAG * canopyWidthM * canopyWidthM * speed * speed;
}

/** Steady falling speed (m/s) for a canopy of this width. */
export function terminalSpeed(canopyWidthM: number): number {
  return Math.sqrt(GRAVITY / PARACHUTE_DRAG) / canopyWidthM;
}

export function addParachute(simulation: Simulation, strokes: Stroke[], info: DrawingInfo): Body | null {
  const canopy = parachuteCanopy(strokes);
  const body = addDrawingBody(simulation.world, strokes, info);
  if (!body || !canopy || canopy.width === 0) return body;
  const widthM = toMeters(canopy.width);
  body.setAngularDamping(FLOATING_ANGULAR_DAMPING);
  body.setSleepingAllowed(false);
  const part: FloatingPart = { part: "parachute", sizeM: widthM };
  body.setUserData({ ...info, ...part });

  // Drag pulls at the canopy, ABOVE the weight hanging below: so it falls canopy-up
  const dragPoint = localPoint(body, canopy.center);
  simulation.addController((step) => {
    const point = body.getWorldPoint(dragPoint);
    const v = body.getLinearVelocityFromWorldPoint(point);
    const speed = v.length();
    if (speed > 1e-6) {
      // Never let drag do more than stop the motion within one step (keeps it stable)
      const accel = Math.min(parachuteDrag(widthM, speed), (0.5 * speed) / TIME_STEP);
      const force = body.getMass() * accel;
      body.applyForce(new Vec2((-v.x / speed) * force, (-v.y / speed) * force), point, true);
    }
    // Drift gently left and right while falling (from the step number: deterministic)
    if (body.getLinearVelocity().y > FALLING_SPEED) {
      const sway = SWAY * Math.sin((2 * Math.PI * step * TIME_STEP) / SWAY_PERIOD);
      body.applyForce(new Vec2(body.getMass() * sway, 0), point, true);
    }
  });
  return body;
}
