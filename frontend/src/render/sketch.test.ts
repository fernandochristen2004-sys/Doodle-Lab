import { describe, expect, it } from "vitest";
import { Vec2, World, type Body } from "planck";
import type { Stroke } from "../ml/render";
import { addDrawingBody } from "../physics/drawingBody";
import { detectWheels } from "../physics/parts";
import { addHelicopter } from "../physics/flying";
import { Simulation } from "../physics/simulation";
import { addVehicle, VEHICLE_SPECS } from "../physics/vehicle";
import { toMeters } from "../physics/units";
import { getSketch, sketchBody, sketchHelicopter, sketchInWorld, sketchVehicle, strokeSeed } from "./sketch";

function circle(cx: number, cy: number, r: number): Stroke {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= 30; i++) {
    xs.push(Math.round(cx + r * Math.cos((2.1 * Math.PI * i) / 30)));
    ys.push(Math.round(cy + r * Math.sin((2.1 * Math.PI * i) / 30)));
  }
  return [xs, ys];
}

const square: Stroke = [[100, 200, 200, 100, 100], [100, 100, 200, 200, 100]];
const antenna: Stroke = [[150, 150], [100, 60]];
const carBody: Stroke = [[100, 380, 380, 300, 260, 170, 140, 100, 100], [200, 200, 140, 140, 100, 100, 140, 140, 200]];

describe("sketches follow their bodies", () => {
  it("line up with the drawing when attached", () => {
    const world = new World();
    const body = addDrawingBody(world, [square, antenna], { label: "car" })!;
    const sketch = sketchBody(body, [square, antenna]);
    const [loop, line] = sketchInWorld(body, sketch);
    expect(loop[0][0]).toBeCloseTo(toMeters(100), 5);
    expect(loop[0][1]).toBeCloseTo(toMeters(100), 5);
    expect(line[1][1]).toBeCloseTo(toMeters(60), 5);
  });

  it("knows which strokes are loops (joined up) and which are lines", () => {
    const world = new World();
    const body = addDrawingBody(world, [square, antenna], { label: "car" })!;
    const sketch = sketchBody(body, [square, antenna]);
    expect(sketch.lines.map((l) => l.closed)).toEqual([true, false]);
  });

  it("keeps a short straight line (a balloon's string) as a line", () => {
    const world = new World();
    const strokes: Stroke[] = [square, [[452, 455, 457, 460], [235, 243, 251, 260]]];
    const body = addDrawingBody(world, strokes, { label: "hot air balloon" })!;
    const sketch = sketchBody(body, strokes);
    expect(sketch.lines[1].closed).toBe(false);
    expect(sketch.lines[1].points).toHaveLength(4); // all of it, not folded up into one spot
  });

  it("move and turn with the body", () => {
    const world = new World();
    const body = addDrawingBody(world, [square], { label: "car" })!;
    const sketch = sketchBody(body, [square]);
    body.setTransform(new Vec2(10, 5), Math.PI / 2); // the square's center moves to (10, 5), turned 90°
    for (const [x, y] of sketchInWorld(body, sketch)[0]) {
      // Every corner of a 2.5 m square is 1.25 m from its center on both axes
      expect(Math.abs(x - 10)).toBeCloseTo(1.25, 5);
      expect(Math.abs(y - 5)).toBeCloseTo(1.25, 5);
    }
  });

  it("put each wheel's stroke on its own wheel, so wheels visibly spin", () => {
    const world = new World();
    const strokes = [carBody, circle(160, 205, 30), circle(320, 205, 30)];
    const wheels = detectWheels(strokes);
    const vehicle = addVehicle(world, strokes, wheels, { label: "car" }, VEHICLE_SPECS.car)!;
    sketchVehicle(vehicle, strokes, wheels);
    expect(getSketch(vehicle.chassis)!.lines).toHaveLength(1); // just the body
    for (const wheel of vehicle.wheels) {
      const sketch = getSketch(wheel)!;
      // The stroke is centered on the wheel: every point about 30 px (0.75 m) from its axle
      for (const [x, y] of sketch.lines[0].points) expect(Math.hypot(x, y)).toBeCloseTo(0.75, 0);
    }
  });

  it("put a helicopter's rotor strokes on the rotor, so they spin", () => {
    const cabin = circle(400, 300, 40);
    const mast: Stroke = [[400, 400], [260, 240]];
    const blades: Stroke = [[340, 460], [238, 238]];
    const strokes = [cabin, mast, blades];
    let heli: Body | null = null;
    const sim = new Simulation((_world, s) => { heli = addHelicopter(s, strokes, { label: "helicopter" }); });
    sketchHelicopter(heli!, strokes);
    expect(getSketch(heli!)!.lines).toHaveLength(2); // cabin and mast
    const rotor = heli!.getJointList()!.other!;
    expect(getSketch(rotor)!.lines).toHaveLength(1); // the blades
    const before = sketchInWorld(rotor, getSketch(rotor)!)[0][0];
    for (let i = 0; i < 90; i++) sim.step();
    const after = sketchInWorld(rotor, getSketch(rotor)!)[0][0];
    expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeGreaterThan(0.3); // the blade tip moved
  });
});

describe("sketch style", () => {
  it("gives the same drawing the same seed, so it looks identical after Reset", () => {
    expect(strokeSeed([square, antenna])).toBe(strokeSeed([square, antenna]));
    expect(strokeSeed([square])).not.toBe(strokeSeed([antenna]));
  });
});
