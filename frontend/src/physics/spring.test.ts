import { describe, expect, it } from "vitest";
import type { Body } from "planck";
import type { Stroke } from "../ml/render";
import { addDrawnBall } from "./objects";
import { addBoundaries, addBox } from "./scene";
import { Simulation } from "./simulation";
import { addSpring, analyzeSpring, countCorners, springLaunchSpeed, type SpringPart } from "./spring";
import { toMeters } from "./units";

const W = 800;
const H = 450;

/** A zigzag from (x, y) going right: `corners` turns, `height` px tall, `step` px per leg. */
function zigzag(x: number, y: number, corners: number, height: number, step = 25, tilt = 0): Stroke {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= corners + 1; i++) {
    const px = i * step;
    const py = i % 2 === 0 ? 0 : -height;
    // Optional tilt (radians) around the start point
    xs.push(Math.round(x + px * Math.cos(tilt) - py * Math.sin(tilt)));
    ys.push(Math.round(y + px * Math.sin(tilt) + py * Math.cos(tilt)));
  }
  return [xs, ys];
}

function circle(cx: number, cy: number, r: number): Stroke {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= 30; i++) {
    xs.push(Math.round(cx + r * Math.cos((2.1 * Math.PI * i) / 30)));
    ys.push(Math.round(cy + r * Math.sin((2.1 * Math.PI * i) / 30)));
  }
  return [xs, ys];
}

function scene(build: (s: Simulation) => Body | null) {
  let body: Body | null = null;
  const sim = new Simulation((world, s) => {
    addBoundaries(world, toMeters(W), toMeters(H));
    body = build(s);
  });
  return { sim, body: body as Body | null };
}

/** The highest point (smallest y, metres) a body reaches after its first landing. */
function bounceHeight(sim: Simulation, body: Body, seconds = 4): number {
  let landed = false;
  let highest = Infinity;
  for (let i = 0; i < seconds * 60; i++) {
    sim.step();
    const vy = body.getLinearVelocity().y;
    if (!landed && vy < -0.5) landed = true; // moving up: it has bounced
    if (landed) highest = Math.min(highest, body.getPosition().y);
  }
  return highest;
}

describe("counting zigzag corners", () => {
  it("counts each turn once", () => {
    expect(countCorners([0, 10, 0, 10, 0, 10], 10)).toBe(4);
  });

  it("ignores small wiggles from a shaky hand", () => {
    expect(countCorners([0, 10, 9, 10, 0, 1, 0, 10], 10)).toBe(2);
  });

  it("finds the corners of a drawn zigzag", () => {
    const shape = analyzeSpring([zigzag(300, 400, 6, 50)])!;
    expect(shape.corners).toBe(6);
  });
});

describe("spring strength and direction", () => {
  it("launches faster with more corners, and faster when taller", () => {
    expect(springLaunchSpeed(8, 1)).toBeGreaterThan(springLaunchSpeed(4, 1));
    expect(springLaunchSpeed(6, 2)).toBeGreaterThan(springLaunchSpeed(6, 1));
    expect(springLaunchSpeed(100, 100)).toBe(16); // capped, so nothing flies far out of the level
  });

  it("points straight up for a zigzag drawn flat", () => {
    const { direction } = analyzeSpring([zigzag(300, 400, 6, 50)])!;
    expect(direction[0]).toBeCloseTo(0, 1);
    expect(direction[1]).toBeCloseTo(-1, 1);
  });

  it("launches at an angle when drawn tilted", () => {
    // Tilted 25° so its right end is higher. Like any slope rising to the right,
    // its top face points up and to the LEFT
    const { direction } = analyzeSpring([zigzag(300, 400, 8, 40, 25, (-25 * Math.PI) / 180)])!;
    expect(direction[0]).toBeLessThan(-0.3);
    expect(direction[1]).toBeLessThan(-0.8);
  });

  it("launches straight up when a messy zigzag is only roughly tilted", () => {
    // Short and tall (not long and flat), drawn at 30°: hand-drawn drift, not a deliberate slant
    const { direction } = analyzeSpring([zigzag(300, 400, 3, 60, 25, (-30 * Math.PI) / 180)])!;
    expect(direction).toEqual([0, -1]);
  });

  it("has a level pad when it launches straight up, even if the zigzag drifts", () => {
    const drifting = zigzag(300, 400, 8, 40, 25, (-10 * Math.PI) / 180); // slopes 10° by accident
    const shape = analyzeSpring([drifting])!;
    expect(shape.direction).toEqual([0, -1]);
    expect(shape.angle).toBe(0);
  });
});

describe("spring in the world", () => {
  const spring = zigzag(330, 440, 6, 40); // lying on the floor

  it("stays where it was drawn", () => {
    const { sim, body } = scene((s) => addSpring(s, [spring], { label: "zigzag" }));
    const before = body!.getPosition().clone();
    for (let i = 0; i < 60; i++) sim.step();
    expect(body!.isStatic()).toBe(true);
    expect(body!.getPosition()).toEqual(before);
  });

  it("bounces a ball far higher than the floor does", () => {
    const onFloor = scene((s) => addDrawnBall(s, [circle(150, 250, 20)], { label: "circle" }));
    let ball: Body | null = null;
    const onSpring = scene((s) => {
      addSpring(s, [spring], { label: "zigzag" });
      ball = addDrawnBall(s, [circle(405, 250, 20)], { label: "circle" });
      return ball;
    });
    const floorTop = bounceHeight(onFloor.sim, onFloor.body!);
    const springTop = bounceHeight(onSpring.sim, ball!);
    expect(springTop).toBeLessThan(floorTop - 2); // at least 2 m higher
  });

  it("launches a box (which doesn't bounce by itself) high into the air", () => {
    let box: Body | null = null;
    const { sim } = scene((s) => {
      addSpring(s, [spring], { label: "zigzag" });
      box = addBox(s.world, toMeters(405), toMeters(300), 0.8, 0.8);
      return box;
    });
    const top = bounceHeight(sim, box!);
    expect(toMeters(440) - top).toBeGreaterThan(4); // more than 4 m above the floor
  });

  it("doesn't launch things touching it from below", () => {
    let ball: Body | null = null;
    const { sim } = scene((s) => {
      addSpring(s, [zigzag(330, 150, 6, 40)], { label: "zigzag" }); // floating in the air
      ball = addDrawnBall(s, [circle(405, 300, 20)], { label: "circle" });
      ball!.setLinearVelocity({ x: 0, y: -9 } as never); // thrown up into it
      return ball;
    });
    let fastestUp = 0;
    for (let i = 0; i < 60; i++) {
      sim.step();
      fastestUp = Math.max(fastestUp, -ball!.getLinearVelocity().y);
    }
    expect(fastestUp).toBeLessThanOrEqual(9); // never sped up: it just bumped the spring
  });

  it("records its launch speed and direction for the game", () => {
    const { body } = scene((s) => addSpring(s, [spring], { label: "zigzag" }));
    const data = body!.getUserData() as SpringPart & { label: string };
    expect(data.label).toBe("zigzag");
    expect(data.part).toBe("spring");
    expect(data.corners).toBe(6);
    expect(data.launchSpeed).toBeCloseTo(springLaunchSpeed(6, 1), 1);
  });
});
