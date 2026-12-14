import { describe, expect, it } from "vitest";
import type { World } from "planck";
import { FixedStepper, Simulation, TIME_STEP } from "./simulation";
import { addBall, addBoundaries, addBox, addRamp } from "./scene";

/** A small test scene: a ramp, a ball and a stack of boxes in a 20 x 11 m room. */
function buildTestScene(world: World) {
  addBoundaries(world, 20, 11);
  addRamp(world, 2, 6, 10, 9);
  addBall(world, 3, 4, 0.5);
  for (let i = 0; i < 4; i++) addBox(world, 14, 9.5 - i * 1.05, 1, 1, i * 0.1);
}

function snapshot(sim: Simulation) {
  const bodies = [];
  for (let b = sim.world.getBodyList(); b; b = b.getNext()) {
    const p = b.getPosition();
    bodies.push([p.x, p.y, b.getAngle()]);
  }
  return bodies;
}

describe("Simulation", () => {
  it("is deterministic: same scene + same steps = identical positions", () => {
    const a = new Simulation(buildTestScene);
    const b = new Simulation(buildTestScene);
    for (let i = 0; i < 600; i++) {
      a.step();
      b.step();
    }
    expect(snapshot(a)).toEqual(snapshot(b)); // exactly equal, not just close
  });

  it("lets a dropped ball fall and come to rest on the floor", () => {
    const sim = new Simulation((world) => {
      addBoundaries(world, 20, 11);
      addBall(world, 10, 2, 0.5);
    });
    for (let i = 0; i < 600; i++) sim.step(); // 10 simulated seconds
    let ball = sim.world.getBodyList();
    while (ball && ball.isStatic()) ball = ball.getNext();
    expect(ball!.getPosition().y).toBeCloseTo(11 - 0.5, 1); // resting on the floor (y = 11)
    expect(ball!.getLinearVelocity().length()).toBeLessThan(0.01);
  });

  it("counts steps and simulated time", () => {
    const sim = new Simulation(() => {});
    for (let i = 0; i < 120; i++) sim.step();
    expect(sim.stepCount).toBe(120);
    expect(sim.time).toBeCloseTo(2, 10);
  });
});

describe("FixedStepper", () => {
  it("turns real frame times into whole fixed steps, carrying leftovers", () => {
    let steps = 0;
    const stepper = new FixedStepper(() => steps++);
    stepper.advance(TIME_STEP * 0.5); // half a step: nothing yet
    expect(steps).toBe(0);
    stepper.advance(TIME_STEP * 0.6); // leftover + this = 1.1 steps
    expect(steps).toBe(1);
  });

  it("runs the same number of steps at 60 Hz and 120 Hz screens", () => {
    let at60 = 0;
    let at120 = 0;
    const s60 = new FixedStepper(() => at60++);
    const s120 = new FixedStepper(() => at120++);
    for (let i = 0; i < 60; i++) s60.advance(1 / 60);
    for (let i = 0; i < 120; i++) s120.advance(1 / 120);
    expect(Math.abs(at60 - 60)).toBeLessThanOrEqual(1);
    expect(Math.abs(at120 - 60)).toBeLessThanOrEqual(1);
  });

  it("doesn't fast-forward after a long pause (e.g. a background tab)", () => {
    let steps = 0;
    const stepper = new FixedStepper(() => steps++);
    stepper.advance(10); // 10 seconds away
    expect(steps).toBeLessThanOrEqual(5);
  });
});
