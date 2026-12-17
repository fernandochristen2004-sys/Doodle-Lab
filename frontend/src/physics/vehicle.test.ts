import { describe, expect, it } from "vitest";
import type { Body } from "planck";
import type { Stroke } from "../ml/render";
import { detectWheels } from "./parts";
import { addBoundaries, addRamp } from "./scene";
import { Simulation } from "./simulation";
import { addVehicle, isEngineRunning, stopAllEngines, VEHICLE_SPECS, wheelOutline, type Vehicle, type VehicleSpec } from "./vehicle";
import { toMeters } from "./units";

/** A hand-drawn-ish circle with smooth wobble (like a real hand). */
function circle(cx: number, cy: number, r: number, wobble = 0, n = 36): Stroke {
  const xs: number[] = [];
  const ys: number[] = [];
  let seed = 7;
  let noise = 0;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i <= n; i++) {
    const t = ((2 * Math.PI + 0.2) * i) / n;
    noise = 0.7 * noise + 0.6 * wobble * (rand() * 2 - 1);
    xs.push(Math.round(cx + r * (1 + noise) * Math.cos(t)));
    ys.push(Math.round(cy + r * (1 + noise) * Math.sin(t)));
  }
  return [xs, ys];
}

/** A car body with two wheels of radius `wheelR` px, resting near the floor of a 450 px tall room. */
function car(wheelR: number, wobble = 0): Stroke[] {
  const body: Stroke = [[100, 260, 260, 220, 200, 150, 130, 100, 100], [300, 300, 260, 260, 235, 235, 260, 260, 300]];
  return [body, circle(135, 300 + wheelR * 0.6, wheelR, wobble), circle(225, 300 + wheelR * 0.6, wheelR, wobble)];
}

interface Run {
  vehicle: Vehicle;
  simulation: Simulation;
}

function build(strokes: Stroke[], spec: VehicleSpec = VEHICLE_SPECS.car, extra?: (sim: Simulation) => void): Run {
  const wheels = detectWheels(strokes);
  let vehicle: Vehicle | null = null;
  const simulation = new Simulation((world, sim) => {
    addBoundaries(world, 80, toMeters(450)); // a long room: 80 m wide
    vehicle = addVehicle(world, strokes, wheels, { label: "test" }, spec, sim);
    extra?.(sim);
  });
  return { vehicle: vehicle!, simulation };
}

/** Drive for `seconds` after a 1 s settle; returns distance, vertical shaking and maximum tilt. */
function drive(run: Run, seconds: number) {
  const { vehicle, simulation } = run;
  for (let i = 0; i < 60; i++) simulation.step();
  const x0 = vehicle.chassis.getPosition().x;
  const vy: number[] = [];
  let maxTilt = 0;
  for (let i = 0; i < 60 * seconds; i++) {
    simulation.step();
    if (i > 60) vy.push(vehicle.chassis.getLinearVelocity().y); // after the landing
    maxTilt = Math.max(maxTilt, Math.abs(vehicle.chassis.getAngle()));
  }
  return {
    distance: vehicle.chassis.getPosition().x - x0,
    shake: Math.sqrt(vy.reduce((s, v) => s + v * v, 0) / vy.length),
    maxTilt,
  };
}

const position = (b: Body) => [b.getPosition().x, b.getPosition().y, b.getAngle()];

describe("vehicles", () => {
  it("builds a chassis plus one separate body per wheel, joined by motorized axles", () => {
    const { vehicle } = build(car(24));
    expect(vehicle.wheels).toHaveLength(2);
    expect(vehicle.joints).toHaveLength(2);
    expect(isEngineRunning(vehicle.joints)).toBe(true);
  });

  it("drives to the right and stays upright", () => {
    const result = drive(build(car(24)), 3);
    expect(result.distance).toBeGreaterThan(5);
    expect(result.maxTilt).toBeLessThan(0.35); // under 20°
  });

  it("CHECKPOINT: bigger wheels make the same car go faster", () => {
    const small = drive(build(car(18)), 3).distance;
    const big = drive(build(car(30)), 3).distance;
    // Same motor speed (turns per second), so distance grows with wheel size (30/18 = 1.67x)
    expect(big / small).toBeGreaterThan(1.4);
  });

  it("lumpy wheels ride bumpier than smooth ones", () => {
    const smooth = drive(build(car(24)), 3).shake;
    const lumpy = drive(build(car(24, 0.3)), 3).shake;
    expect(lumpy).toBeGreaterThan(smooth * 2);
  });

  it("starts gently: the motor ramps up instead of jumping to full speed", () => {
    const { vehicle, simulation } = build(car(24));
    simulation.step();
    const early = vehicle.joints[0].getMotorSpeed();
    for (let i = 0; i < 120; i++) simulation.step();
    expect(early).toBeLessThan(VEHICLE_SPECS.car.motorSpeed * 0.1);
    expect(vehicle.joints[0].getMotorSpeed()).toBe(VEHICLE_SPECS.car.motorSpeed);
  });

  it("a skateboard has no motor: it stays put on flat ground but rolls down a ramp", () => {
    const board: Stroke[] = [[[100, 300, 300, 100, 100], [300, 300, 312, 312, 300]], circle(130, 322, 10), circle(270, 322, 10)];
    const flat = drive(build(board, VEHICLE_SPECS.skateboard), 2).distance;
    expect(Math.abs(flat)).toBeLessThan(0.2);

    // Same board on a slope going down to the right
    const raised: Stroke[] = board.map(([xs, ys]) => [xs, ys.map((y) => y - 200)]);
    const run = build(raised, VEHICLE_SPECS.skateboard, (sim) => addRamp(sim.world, 1, 3.4, 30, 11));
    expect(drive(run, 2).distance).toBeGreaterThan(1);
  });

  it("switches its engine off when it drives into a wall, instead of climbing it and flipping", () => {
    // The room is only 12 m wide: the car reaches the right wall in about 2 seconds
    const wheels = detectWheels(car(30));
    let vehicle: Vehicle | null = null;
    const simulation = new Simulation((world, sim) => {
      addBoundaries(world, 12, toMeters(450));
      vehicle = addVehicle(world, car(30), wheels, { label: "car" }, VEHICLE_SPECS.car, sim);
    });
    const v = vehicle as unknown as Vehicle;
    let maxTilt = 0;
    for (let i = 0; i < 60 * 6; i++) {
      simulation.step();
      maxTilt = Math.max(maxTilt, Math.abs(v.chassis.getAngle()));
    }
    expect(isEngineRunning(v.joints)).toBe(false); // engine off
    expect(maxTilt).toBeLessThan(Math.PI / 2); // never went past vertical
    expect(Math.abs(v.chassis.getAngle())).toBeLessThan(0.5); // back on its wheels
  });

  it("switches its engine off when it hits a wall straight away, while still speeding up", () => {
    const wheels = detectWheels(car(30));
    let vehicle: Vehicle | null = null;
    const simulation = new Simulation((world, sim) => {
      addBoundaries(world, toMeters(280), toMeters(450)); // the wall is just in front of the car
      vehicle = addVehicle(world, car(30), wheels, { label: "car" }, VEHICLE_SPECS.car, sim);
    });
    const v = vehicle as unknown as Vehicle;
    let maxTilt = 0;
    for (let i = 0; i < 60 * 4; i++) {
      simulation.step();
      maxTilt = Math.max(maxTilt, Math.abs(v.chassis.getAngle()));
    }
    expect(isEngineRunning(v.joints)).toBe(false);
    expect(maxTilt).toBeLessThan(Math.PI / 4); // it never reared up
  });

  it("does not switch the engine off while the vehicle is falling to the ground", () => {
    const raised = car(24).map(([xs, ys]) => [xs, ys.map((y) => y - 250)] as Stroke); // drawn high up
    const { vehicle, simulation } = build(raised);
    for (let i = 0; i < 60 * 3; i++) simulation.step();
    expect(isEngineRunning(vehicle.joints)).toBe(true);
  });

  it("keeps the engine on while it is driving freely", () => {
    const { vehicle, simulation } = build(car(24));
    for (let i = 0; i < 60 * 3; i++) simulation.step();
    expect(isEngineRunning(vehicle.joints)).toBe(true);
  });

  it("the Stop engines button switches every motor off", () => {
    const { vehicle, simulation } = build(car(24));
    for (let i = 0; i < 120; i++) simulation.step();
    expect(stopAllEngines(simulation.world)).toBe(2);
    expect(isEngineRunning(vehicle.joints)).toBe(false);
    for (let i = 0; i < 180; i++) simulation.step(); // brakes gently...
    expect(Math.abs(vehicle.chassis.getLinearVelocity().x)).toBeLessThan(0.2); // ...to a stop
    expect(stopAllEngines(simulation.world)).toBe(0); // nothing left to stop
  });

  it("is deterministic, motors and suspension included", () => {
    const a = build(car(24, 0.3));
    const b = build(car(24, 0.3));
    for (let i = 0; i < 400; i++) {
      a.simulation.step();
      b.simulation.step();
    }
    expect(position(a.vehicle.chassis)).toEqual(position(b.vehicle.chassis));
    expect(a.vehicle.wheels.map(position)).toEqual(b.vehicle.wheels.map(position));
  });
});

describe("wheelOutline", () => {
  it("traces a smooth wheel as a regular 12-sided shape at the fitted radius", () => {
    const [wheel] = detectWheels(car(24));
    const outline = wheelOutline(wheel);
    expect(outline).toHaveLength(12);
    for (const [x, y] of outline) expect(Math.hypot(x, y)).toBeCloseTo(toMeters(wheel.radius), 1);
  });

  it("fills in the missing part of an open (U-shaped) wheel with the fitted radius", () => {
    const u: Stroke = [
      Array.from({ length: 19 }, (_, i) => Math.round(160 + 30 * Math.cos((i / 18) * Math.PI))),
      Array.from({ length: 19 }, (_, i) => Math.round(300 + 30 * Math.sin((i / 18) * Math.PI))),
    ];
    const body: Stroke = [[100, 260, 260, 100, 100], [300, 300, 250, 250, 300]];
    const [wheel] = detectWheels([body, u]);
    const radii = wheelOutline(wheel).map(([x, y]) => Math.hypot(x, y));
    expect(Math.min(...radii)).toBeGreaterThan(toMeters(wheel.radius) * 0.85); // round all the way
  });
});
