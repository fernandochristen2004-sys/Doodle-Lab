/**
 * Things that fly: helicopters and airplanes.
 *
 * "Parts matter":
 *   - HELICOPTER: the rotor (what's drawn on top) becomes its own body that SPINS
 *     around the top of the mast. Lift pushes up at the rotor's hub, and A BIGGER
 *     ROTOR LIFTS MORE STRONGLY, so the helicopter hovers and slowly rises.
 *     "Stop engines" stops the rotor, and the helicopter drops.
 *   - AIRPLANE: glides forward and slowly comes down. BIGGER WINGS GLIDE FURTHER:
 *     the wings set the glide ratio (metres forward for every metre down).
 *
 * Forces come from per-step controllers that only depend on the step number and
 * the world, so the simulation stays deterministic.
 */
import { RevoluteJoint, Vec2, type Body, type World } from "planck";
import type { Stroke } from "../ml/render";
import { addDrawingBody, type DrawingInfo } from "./drawingBody";
import { boundingBox, closeLoop, convexHull, distance, signedArea, type Point } from "./geometry";
import { GRAVITY, TIME_STEP, type Simulation } from "./simulation";
import { toMeters } from "./units";

// Helicopter
// Lift = weight x (1 + ROTOR_LIFT_GROWTH x rotor span in metres) once the rotor is up to
// speed. With air drag, a 1 m rotor rises at ~0.4 m/s, 3 m at ~1.2 m/s, 5 m at ~2 m/s.
export const ROTOR_LIFT_GROWTH = 0.08;
const HELICOPTER_AIR_DRAG = 2; // linear damping: a gentle, steady climb
const HELICOPTER_ANGULAR_DAMPING = 3;
export const ROTOR_SPEED = 15; // radians per second (about 2.4 turns per second)
export const SPIN_UP_SECONDS = 1; // the rotor speeds up first, then the helicopter lifts off
const ROTOR_DENSITY = 0.001; // almost weightless, so spinning it doesn't twist the helicopter
const MIN_MAST_ASPECT = 3; // a mast is a nearly upright line: at least 3x taller than wide

// Airplane
export const GLIDE_SPEED = 6; // m/s: the speed it's thrown at, and its steady gliding speed
// Glide ratio = MIN + EXTRA x (wing area / body area, up to 1): from 2 (no wings, drops
// steeply) to 6 (wings as big as the body: 6 m forward for every metre down).
export const MIN_GLIDE_RATIO = 2;
export const EXTRA_GLIDE_RATIO = 4;
const AIRPLANE_ANGULAR_DAMPING = 5; // flies at the angle it was drawn, without tumbling
const TAIL_SHARE = 0.25; // each end quarter of the body is checked for a tail fin
const CLEAR_FIN = 0.1; // the tail must rise at least 10% of the body's length higher than the nose

export interface RotorPart {
  part: "rotor";
  helicopter: Body;
  strokeIndices: number[]; // which of the drawing's strokes are the rotor (to draw them spinning)
}

export interface HelicopterPart {
  part: "helicopter";
  rotorSpan: number; // metres
}

export interface AirplanePart {
  part: "airplane";
  glideRatio: number;
  direction: 1 | -1; // 1 = flies right, -1 = flies left
}

const toPoints = ([xs, ys]: Stroke): Point[] =>
  xs.slice(0, Math.min(xs.length, ys.length)).map((x, i) => [x, ys[i]] as Point);

/** Area of a stroke as a filled shape (its closed loop, or its outline if it's open), in px². */
function areaOf(points: Point[], openAsHull = true): number {
  const loop = closeLoop(points);
  if (loop) return Math.abs(signedArea(loop));
  return openAsHull && points.length >= 3 ? Math.abs(signedArea(convexHull(points))) : 0;
}

// ---------------------------------------------------------------- helicopter

export interface RotorShape {
  rotorStrokes: number[]; // indices of the strokes that spin
  hub: Point; // the point it spins around (pixels)
  span: number; // the rotor's size: twice its furthest reach from the hub (pixels)
}

/**
 * Find the rotor: everything drawn mostly ABOVE the cabin (the biggest shape with
 * something drawn on top of it).
 * A nearly upright line under the rotor is the mast: it stays with the cabin, and
 * its top end is the hub. Without a mast, the hub is the middle of the rotor.
 * Kids draw rotors seen from the side (a line) or from above (a flower of blades);
 * both spin around the hub.
 */
export function findRotor(strokes: Stroke[]): RotorShape | null {
  const paths = strokes.map(toPoints);
  const usable = paths.map((_, i) => i).filter((i) => paths[i].length > 0);
  if (usable.length < 2) return null; // one stroke: nothing separate to spin
  // The cabin is the biggest shape that has something drawn above it (the rotor sits on
  // top of the cabin). Not simply the biggest closed shape: kids draw open cabins, and
  // rotors bigger than the cabin, so that picked the skids or the rotor itself.
  const boxes = paths.map((p) => (p.length > 0 ? boundingBox(p) : null));
  const hasSomethingAbove = (i: number) => usable.some((j) => {
    if (j === i) return false;
    const me = boxes[i]!, other = boxes[j]!;
    const overlapsSideways = other.minX < me.minX + me.width && me.minX < other.minX + other.width;
    return overlapsSideways && other.minY + other.height / 2 < me.minY + 0.25 * me.height;
  });
  const biggest = (indices: number[]) => indices.reduce((a, b) => (areaOf(paths[b]) > areaOf(paths[a]) ? b : a));
  const candidates = usable.filter(hasSomethingAbove);
  const cabin = biggest(candidates.length > 0 ? candidates : usable);
  const cabinTop = boxes[cabin]!.minY;

  const isMast = (i: number) => {
    const box = boundingBox(paths[i]);
    const ys = paths[i].map(([, y]) => y);
    return paths[i].length >= 2 && box.height >= MIN_MAST_ASPECT * Math.max(box.width, 1) // tall and thin
      && Math.max(...ys) >= cabinTop - 15 // reaches down to the cabin...
      && Math.min(...ys) < cabinTop - 5; // ...and sticks up above it
  };
  const others = usable.filter((i) => i !== cabin);
  const masts = others.filter(isMast);
  const rotorStrokes = others.filter((i) => !masts.includes(i)
    && paths[i].filter(([, y]) => y < cabinTop).length >= 0.6 * paths[i].length);
  if (rotorStrokes.length === 0) return null;

  const rotorPoints = rotorStrokes.flatMap((i) => paths[i]);
  let hub: Point;
  if (masts.length > 0) {
    const mastPoints = masts.flatMap((i) => paths[i]);
    hub = mastPoints.reduce((a, b) => (b[1] < a[1] ? b : a)); // the mast's top end
  } else {
    hub = [rotorPoints.reduce((s, p) => s + p[0], 0) / rotorPoints.length,
      rotorPoints.reduce((s, p) => s + p[1], 0) / rotorPoints.length];
  }
  const span = 2 * Math.max(...rotorPoints.map((p) => distance(p, hub)));
  return { rotorStrokes, hub, span };
}

/** Upward lift (newtons) of a helicopter at full rotor speed: bigger rotor = more lift per kg. */
export function rotorLift(weight: number, rotorSpanM: number): number {
  return weight * (1 + ROTOR_LIFT_GROWTH * rotorSpanM);
}

export function addHelicopter(simulation: Simulation, strokes: Stroke[], info: DrawingInfo): Body | null {
  const world = simulation.world;
  const rotor = findRotor(strokes);
  const cabinStrokes = rotor ? strokes.filter((_, i) => !rotor.rotorStrokes.includes(i)) : strokes;
  const body = addDrawingBody(world, cabinStrokes, info);
  if (!body) return null;
  body.setLinearDamping(HELICOPTER_AIR_DRAG);
  body.setAngularDamping(HELICOPTER_ANGULAR_DAMPING);
  body.setSleepingAllowed(false);
  const spanM = rotor ? toMeters(rotor.span) : 0;
  const part: HelicopterPart = { part: "helicopter", rotorSpan: spanM };
  body.setUserData({ ...info, ...part });

  // The rotor: its own body, spun by a motor at the hub. Its shapes are sensors (they
  // touch nothing), so spinning blades never knock things over or catch on the ground.
  const hub = rotor ? new Vec2(toMeters(rotor.hub[0]), toMeters(rotor.hub[1])) : body.getWorldCenter().clone();
  let joint: RevoluteJoint | null = null;
  if (rotor) {
    const blades = addDrawingBody(world, rotor.rotorStrokes.map((i) => strokes[i]), info);
    if (blades) {
      for (let f = blades.getFixtureList(); f; f = f.getNext()) {
        f.setSensor(true);
        f.setDensity(ROTOR_DENSITY);
      }
      blades.resetMassData();
      blades.setSleepingAllowed(false);
      const rotorPart: RotorPart = { part: "rotor", helicopter: body, strokeIndices: rotor.rotorStrokes };
      blades.setUserData(rotorPart);
      joint = world.createJoint(new RevoluteJoint({
        enableMotor: true, motorSpeed: 0, maxMotorTorque: 1000,
      }, body, blades, hub)) as RevoluteJoint;
    }
  }

  // Lift pushes at the hub, above the cabin: like a pendulum, it hangs upright
  const liftPoint = body.getLocalPoint(hub);
  const spinUpSteps = SPIN_UP_SECONDS / TIME_STEP;
  let power = 0; // 0 = engine off, 1 = full speed
  simulation.addController(() => {
    const running = !stoppedHelicopters.has(body);
    // Speed up gradually when starting; wind down gradually when stopped
    power = Math.min(1, Math.max(0, power + (running ? 1 : -1) / spinUpSteps));
    joint?.setMotorSpeed(ROTOR_SPEED * power);
    const lift = rotorLift(body.getMass() * GRAVITY, spanM) * power;
    if (lift > 0) body.applyForce(new Vec2(0, -lift), body.getWorldPoint(liftPoint), true);
  });
  return body;
}

const stoppedHelicopters = new WeakSet<Body>();

/** Switch off every helicopter's engine: rotors slow down and they drop. Returns how many. */
export function stopAllRotors(world: World): number {
  let stopped = 0;
  for (let body = world.getBodyList(); body; body = body.getNext()) {
    if ((body.getUserData() as HelicopterPart | null)?.part === "helicopter" && !stoppedHelicopters.has(body)) {
      stoppedHelicopters.add(body);
      stopped++;
    }
  }
  return stopped;
}

// ---------------------------------------------------------------- airplane

export interface AirplaneShape {
  bodyStroke: number; // the fuselage: the biggest shape
  wingArea: number; // px²: the area the other strokes enclose
  bodyArea: number; // px²
  direction: 1 | -1;
}

/**
 * Measure an airplane. Its body (fuselage) is the biggest shape; the wings are the
 * other shapes, measured by the area they enclose (so window lines and a straight
 * line along the body add almost nothing). Kids draw wings from the side or from
 * above, open or closed; all of them count. Which way does it fly? A tail fin sticks up, so
 * the end of the body where the drawing rises clearly higher is the TAIL and it flies
 * the other way. If neither end is clearly higher, it flies to the right.
 */
export function analyzeAirplane(strokes: Stroke[]): AirplaneShape | null {
  const paths = strokes.map(toPoints);
  const usable = paths.map((_, i) => i).filter((i) => paths[i].length > 1);
  if (usable.length === 0) return null;
  const areas = new Map(usable.map((i) => [i, areaOf(paths[i])]));
  const bodyStroke = usable.reduce((a, b) => (areas.get(b)! > areas.get(a)! ? b : a));
  const bodyArea = Math.max(areas.get(bodyStroke)!, 1);
  const wingArea = usable.filter((i) => i !== bodyStroke).reduce((s, i) => s + areas.get(i)!, 0);

  // Tail fin: compare how high the whole drawing reaches over each end quarter of the body
  const bodyBox = boundingBox(paths[bodyStroke]);
  const all = paths.flat();
  const topOver = (from: number, to: number) =>
    Math.min(...all.filter(([x]) => x >= from && x <= to).map(([, y]) => y), Infinity);
  const quarter = bodyBox.width * TAIL_SHARE;
  const leftTop = topOver(bodyBox.minX, bodyBox.minX + quarter);
  const rightTop = topOver(bodyBox.minX + bodyBox.width - quarter, bodyBox.minX + bodyBox.width);
  const clear = CLEAR_FIN * bodyBox.width;
  const direction: 1 | -1 = rightTop < leftTop - clear ? -1 : 1; // tail on the right: flies left
  return { bodyStroke, wingArea, bodyArea, direction };
}

/** Metres forward for every metre down: bigger wings (compared with the body) glide further. */
export function glideRatio(wingArea: number, bodyArea: number): number {
  const share = Math.min(1, Math.max(0, wingArea / Math.max(bodyArea, 1)));
  return MIN_GLIDE_RATIO + EXTRA_GLIDE_RATIO * share;
}

export function addAirplane(simulation: Simulation, strokes: Stroke[], info: DrawingInfo): Body | null {
  const shape = analyzeAirplane(strokes);
  const body = addDrawingBody(simulation.world, strokes, info);
  if (!body || !shape) return body;
  const ratio = glideRatio(shape.wingArea, shape.bodyArea);
  body.setAngularDamping(AIRPLANE_ANGULAR_DAMPING);
  body.setSleepingAllowed(false);
  body.setLinearVelocity(new Vec2(shape.direction * GLIDE_SPEED, 0)); // thrown forward when Play starts
  const part: AirplanePart = { part: "airplane", glideRatio: ratio, direction: shape.direction };
  body.setUserData({ ...info, ...part });

  // Lift (across the motion) and drag (against it) both grow with speed². Lift equals the
  // weight at GLIDE_SPEED, and drag = lift / glide ratio. So the plane settles into a steady
  // glide at about GLIDE_SPEED, coming down 1 m for every `ratio` metres forward.
  simulation.addController(() => {
    const v = body.getLinearVelocity();
    const speed = v.length();
    if (speed < 1e-3) return;
    const lift = body.getMass() * GRAVITY * (speed / GLIDE_SPEED) ** 2;
    const drag = lift / ratio;
    let [px, py] = [v.y / speed, -v.x / speed]; // across the motion...
    if (py > 0) [px, py] = [-px, -py]; // ...on the upward side
    body.applyForceToCenter(new Vec2(px * lift - (v.x / speed) * drag, py * lift - (v.y / speed) * drag), true);
  });
  return body;
}
