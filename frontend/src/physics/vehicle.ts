/**
 * Vehicles: a drawing with wheels becomes a chassis plus separate wheels on
 * motorized axles (Box2D wheel joints, with a little suspension).
 *
 * "Parts matter":
 *   - Every motor turns its wheel at the same speed (radians per second). A wheel
 *     covers 2π·radius of ground per turn, so BIGGER WHEELS GO FASTER.
 *   - Each wheel keeps the shape that was drawn: its outline is traced around
 *     the fitted circle, so a lumpy hand-drawn wheel RIDES BUMPY and a neat one
 *     rolls smoothly.
 *   - Wheels that weren't drawn don't exist: a car with one wheel tips over.
 */
import { Circle, Polygon, Vec2, WheelJoint, type Body, type World } from "planck";
import type { Stroke } from "../ml/render";
import { addDrawingBody, type DrawingInfo } from "./drawingBody";
import { distance, type Point } from "./geometry";
import type { Wheel } from "./parts";
import { GRAVITY, TIME_STEP, type Simulation } from "./simulation";
import { toMeters } from "./units";

export interface VehicleSpec {
  motorSpeed: number; // wheel turning speed in radians per second (0 = no motor, wheels roll freely)
  density: number; // chassis weight per area (wood = 1)
  torque: number; // motor strength, as a multiple of what's needed to hold the vehicle on a slope
}

/** How each wheeled object behaves. Positive speed drives to the right. */
export const VEHICLE_SPECS: Record<string, VehicleSpec> = {
  car: { motorSpeed: 8, density: 1, torque: 1.5 },
  truck: { motorSpeed: 6, density: 1.6, torque: 2 }, // heavier and slower, but strong
  bicycle: { motorSpeed: 9, density: 0.6, torque: 1.2 }, // light and quick
  skateboard: { motorSpeed: 0, density: 0.8, torque: 0 }, // no engine: rolls only downhill or when pushed
};

const WHEEL_SIDES = 12; // the wheel's outline is traced at 12 points (the engine's polygon maximum)
const SMOOTH_ENOUGH = 0.08; // wheels less lumpy than this become perfect circles
// How much of the drawn lumpiness the physics keeps (1 = all). Measured on my 16 drawn
// cars, trucks and bicycles while driving: 0.6 was very bumpy (vertical shake 0.73 m/s),
// 0.35 is clearly bumpy but drivable, perfect circles ~0.03.
export const BUMPINESS = 0.35;
// Motors speed up from 0 to full over this time. Starting at full power flipped 3 of 16
// drawn vehicles backwards (tall, top-heavy drawings do a wheelie); with the ramp, 1 of 16.
export const RAMP_SECONDS = 1;
const ANGULAR_DAMPING = 2; // resists spinning, so top-heavy drawings don't tip too easily
// Engine cut-out: the vehicle is "blocked" when its wheels touch something and try to
// go at least MIN_WHEEL_SPEED, but it moves forward slower than STALL_SPEED for STALL_SECONDS
const MIN_WHEEL_SPEED = 1; // m/s at the wheel's edge (motor speed x radius)
const STALL_SPEED = 0.3; // m/s
const STALL_SECONDS = 0.3;
const MAX_TILT = Math.PI / 3; // 60°: tipping over, so stop pushing
// Physics engines have no rolling friction: a freely spinning wheel never slows down.
// So "engine off" also brakes gently: the motor holds the wheels at speed 0 with only
// this share of its strength, and the vehicle slows smoothly to a stop.
const BRAKE_SHARE = 0.3;

const stoppedJoints = new WeakSet<WheelJoint>(); // engines that were switched off
const SUSPENSION_HZ = 4; // springiness of the axles (bounces per second)
const SUSPENSION_DAMPING = 0.7;

export interface DrawingPart {
  part: "wheel";
  radius: number; // metres
  lumpiness: number;
}

export interface Vehicle {
  chassis: Body;
  wheels: Body[];
  joints: WheelJoint[];
}

/**
 * The wheel's outline in metres around its own center: for each of 12 directions,
 * use how far the drawn stroke reaches in that direction. Where an open wheel (a U
 * or a C) has no stroke, use the fitted radius. Lumps are softened by BUMPINESS.
 */
export function wheelOutline(wheel: Wheel, sides = WHEEL_SIDES, bumpiness = BUMPINESS): Point[] {
  const [cx, cy] = wheel.center;
  const samples = wheel.outline.map(([x, y]) => ({
    angle: Math.atan2(y - cy, x - cx),
    r: distance([x, y], wheel.center),
  }));
  const step = (2 * Math.PI) / sides;
  const outline: Point[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = -Math.PI + i * step;
    // Average the stroke's distance over the points within half a step of this direction
    const near = samples.filter((s) => {
      const d = Math.abs(Math.atan2(Math.sin(s.angle - angle), Math.cos(s.angle - angle)));
      return d <= step / 2;
    });
    const drawn = near.length ? near.reduce((sum, s) => sum + s.r, 0) / near.length : wheel.radius;
    const r = wheel.radius * (1 + bumpiness * (drawn / wheel.radius - 1));
    outline.push([toMeters(r * Math.cos(angle)), toMeters(r * Math.sin(angle))]);
  }
  return outline;
}

/** Build a vehicle from a drawing and its detected wheels (strokes and wheels in canvas pixels). */
export function addVehicle(world: World, strokes: Stroke[], wheels: Wheel[], info: DrawingInfo,
  spec: VehicleSpec, simulation?: Simulation): Vehicle | null {
  const wheelStrokes = new Set(wheels.map((w) => w.strokeIndex));
  const chassisStrokes = strokes.filter((_, i) => !wheelStrokes.has(i));
  const chassis = addDrawingBody(world, chassisStrokes, info, {
    material: { density: spec.density, friction: 0.6, restitution: 0.1 },
  });
  if (!chassis) return null;
  chassis.setAngularDamping(ANGULAR_DAMPING);
  chassis.setSleepingAllowed(false); // a vehicle with an engine must never "fall asleep"

  const wheelBodies: Body[] = [];
  const joints: WheelJoint[] = [];
  for (const wheel of wheels) {
    const center = new Vec2(toMeters(wheel.center[0]), toMeters(wheel.center[1]));
    const body = world.createDynamicBody({ position: center });
    const radius = toMeters(wheel.radius);
    const shape = wheel.lumpiness < SMOOTH_ENOUGH
      ? new Circle(radius)
      : new Polygon(wheelOutline(wheel).map(([x, y]) => new Vec2(x, y)));
    body.createFixture(shape, { density: 1, friction: 0.95, restitution: 0.1 });
    body.setUserData({ part: "wheel", radius, lumpiness: wheel.lumpiness } satisfies DrawingPart);
    body.setSleepingAllowed(false);
    wheelBodies.push(body);
  }

  // Motor strength: enough to turn the wheels against the whole vehicle's weight, times spec.torque
  const totalMass = chassis.getMass() + wheelBodies.reduce((m, b) => m + b.getMass(), 0);
  const averageRadius = wheels.reduce((sum, w) => sum + toMeters(w.radius), 0) / wheels.length;
  const maxMotorTorque = spec.torque * totalMass * GRAVITY * averageRadius;

  wheelBodies.forEach((body) => {
    const joint = world.createJoint(new WheelJoint({
      enableMotor: spec.motorSpeed !== 0,
      motorSpeed: spec.motorSpeed,
      maxMotorTorque,
      frequencyHz: SUSPENSION_HZ,
      dampingRatio: SUSPENSION_DAMPING,
    }, chassis, body, body.getPosition(), new Vec2(0, 1))); // axle slides up and down: suspension
    if (joint) joints.push(joint);
  });

  // Start gently: the motor speed rises from 0 to full over RAMP_SECONDS of simulated
  // time, counted from the first step after the vehicle is built (when Play is pressed).
  // Then watch for trouble: if the vehicle is blocked (a wall, a box) or tipping over,
  // switch the engine off, like a stalling car. Otherwise it would keep pushing, climb
  // the wall and flip onto its roof.
  if (simulation && spec.motorSpeed !== 0) {
    for (const joint of joints) joint.setMotorSpeed(0);
    let firstStep = -1;
    let blockedSteps = 0;
    simulation.addController((step) => {
      if (!isEngineRunning(joints)) return; // engine already off
      if (firstStep < 0) firstStep = step;
      const t = Math.min(1, ((step - firstStep) * TIME_STEP) / RAMP_SECONDS);
      for (const joint of joints) joint.setMotorSpeed(spec.motorSpeed * t);

      const wheelsWantToGo = Math.abs(spec.motorSpeed * t) * averageRadius >= MIN_WHEEL_SPEED;
      const forward = chassis.getLinearVelocity().x * Math.sign(spec.motorSpeed);
      const blocked = wheelsWantToGo && forward < STALL_SPEED && wheelBodies.some(isTouchingSomething);
      blockedSteps = blocked ? blockedSteps + 1 : 0;
      const tipping = Math.abs(chassis.getAngle()) > MAX_TILT;
      if (tipping || blockedSteps * TIME_STEP >= STALL_SECONDS) stopEngine(joints);
    });
  }

  return { chassis, wheels: wheelBodies, joints };
}

/** Is this body touching anything (the ground, a wall, another object)? */
function isTouchingSomething(body: Body): boolean {
  for (let edge = body.getContactList(); edge; edge = edge.next) {
    if (edge.contact.isTouching()) return true;
  }
  return false;
}

/** Is this vehicle's engine still on? */
export function isEngineRunning(joints: WheelJoint[]): boolean {
  return joints.some((j) => j.isMotorEnabled() && !stoppedJoints.has(j));
}

/** Switch a vehicle's engine off and brake gently, so it slows down to a stop. */
export function stopEngine(joints: WheelJoint[]): void {
  for (const joint of joints) {
    if (stoppedJoints.has(joint) || !joint.isMotorEnabled()) continue;
    stoppedJoints.add(joint);
    joint.setMotorSpeed(0);
    joint.setMaxMotorTorque(joint.getMaxMotorTorque() * BRAKE_SHARE);
  }
}

/** Switch off every engine in the world (the "Stop engines" button). Returns how many wheels. */
export function stopAllEngines(world: World): number {
  const running: WheelJoint[] = [];
  for (let joint = world.getJointList(); joint; joint = joint.getNext()) {
    if (joint instanceof WheelJoint && isEngineRunning([joint])) running.push(joint);
  }
  stopEngine(running);
  return running.length;
}
