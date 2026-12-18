import { describe, expect, it } from "vitest";
import type { Body, CircleShape } from "planck";
import type { Stroke } from "../ml/render";
import { addDrawingBody } from "./drawingBody";
import {
  addBalloon, addDrawnBall, addParachute, ballCircle, balloonEnvelope, balloonLift,
  parachuteCanopy, terminalSpeed, BALL_MATERIAL, type FloatingPart,
} from "./objects";
import { addBoundaries } from "./scene";
import { Simulation } from "./simulation";
import { toMeters } from "./units";

const W = 800; // canvas size in pixels, like the play page
const H = 450;

/** A hand-drawn-ish circle: n points, slightly past the start like a real stroke. */
function circle(cx: number, cy: number, r: number, n = 40): Stroke {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = ((2 * Math.PI + 0.15) * i) / n;
    xs.push(Math.round(cx + r * Math.cos(t)));
    ys.push(Math.round(cy + r * Math.sin(t)));
  }
  return [xs, ys];
}

const line = (x1: number, y1: number, x2: number, y2: number): Stroke => [[x1, x2], [y1, y2]];
const box = (x: number, y: number, w: number, h: number): Stroke =>
  [[x, x + w, x + w, x, x], [y, y, y + h, y + h, y]];

/** A balloon: envelope (circle), two strings and a basket below. `s` scales it. */
function balloon(cx: number, cy: number, s = 1): Stroke[] {
  const r = 50 * s;
  return [
    circle(cx, cy, r),
    line(cx - 0.5 * r, cy + 0.85 * r, cx - 0.3 * r, cy + 1.5 * r),
    line(cx + 0.5 * r, cy + 0.85 * r, cx + 0.3 * r, cy + 1.5 * r),
    box(cx - 0.35 * r, cy + 1.5 * r, 0.7 * r, 0.5 * r),
  ];
}

/** A parachute: a dome (closed half circle), strings, and a small person below. */
function parachute(cx: number, top: number, width: number): Stroke[] {
  const r = width / 2;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = Math.PI + (Math.PI * i) / 20; // the top half (y points down)
    xs.push(Math.round(cx + r * Math.cos(t)));
    ys.push(Math.round(top + r + r * Math.sin(t)));
  }
  xs.push(xs[0]); // back along the bottom edge: a closed dome
  ys.push(ys[0]);
  const edge = top + r;
  return [
    [xs, ys],
    line(cx - r, edge, cx, edge + 60),
    line(cx + r, edge, cx, edge + 60),
    box(cx - 8, edge + 60, 16, 24),
  ];
}

function scene(build: (s: Simulation) => Body | null): { sim: Simulation; body: Body } {
  let body: Body | null = null;
  const sim = new Simulation((world, s) => {
    addBoundaries(world, toMeters(W), toMeters(H));
    body = build(s);
  });
  if (!body) throw new Error("no body was created");
  return { sim, body };
}

const run = (sim: Simulation, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) sim.step();
};

describe("ball", () => {
  it("becomes one true circle of rubber, the size that was drawn", () => {
    const { body } = scene((s) => addDrawnBall(s, [circle(400, 100, 40)], { label: "circle" }));
    const fixture = body.getFixtureList()!;
    expect(fixture.getNext()).toBeNull();
    expect(fixture.getShape().getType()).toBe("circle");
    expect((fixture.getShape() as CircleShape).getRadius()).toBeCloseTo(toMeters(40), 1);
    expect(fixture.getRestitution()).toBe(BALL_MATERIAL.restitution);
  });

  it("ignores patterns drawn inside (a soccer ball's patches)", () => {
    const strokes = [circle(400, 200, 60), circle(400, 200, 15), line(380, 170, 420, 230)];
    const fit = ballCircle(strokes)!;
    expect(fit.radius).toBeCloseTo(60, -1);
    expect(fit.center[0]).toBeCloseTo(400, -1);
  });

  it("bounces when dropped", () => {
    const { sim, body } = scene((s) => addDrawnBall(s, [circle(400, 100, 30)], { label: "circle" }));
    let fastestUp = 0;
    for (let i = 0; i < 180; i++) {
      sim.step();
      fastestUp = Math.max(fastestUp, -body.getLinearVelocity().y);
    }
    expect(fastestUp).toBeGreaterThan(3); // m/s upward after hitting the floor
  });

  it("is heavier when drawn bigger", () => {
    const small = scene((s) => addDrawnBall(s, [circle(200, 100, 20)], { label: "circle" })).body;
    const big = scene((s) => addDrawnBall(s, [circle(500, 100, 40)], { label: "circle" })).body;
    expect(big.getMass() / small.getMass()).toBeCloseTo(4, 0); // twice the size, 4x the area
  });
});

describe("hot air balloon", () => {
  it("finds the envelope, not the basket", () => {
    const envelope = balloonEnvelope(balloon(400, 150))!;
    expect(envelope.center[1]).toBeCloseTo(150, -1);
    expect(envelope.size).toBeGreaterThan(80); // a circle of radius 50 has size √(π·50²) ≈ 89
  });

  it("lifts more than its weight, and more per kilogram when bigger", () => {
    expect(balloonLift(10, 2)).toBeGreaterThan(10);
    expect(balloonLift(10, 4) / 10).toBeGreaterThan(balloonLift(10, 2) / 10);
  });

  it("floats up and stops at the ceiling", () => {
    const { sim, body } = scene((s) => addBalloon(s, balloon(400, 300), { label: "hot air balloon" }));
    const startY = body.getPosition().y;
    run(sim, 1.5);
    expect(body.getPosition().y).toBeLessThan(startY - 1); // rose more than 1 m
    run(sim, 8);
    expect(body.getPosition().y).toBeGreaterThan(0); // still inside the level
    expect(body.getPosition().y).toBeLessThan(3); // resting against the ceiling
  });

  it("rises faster when drawn bigger", () => {
    const riseIn = (scale: number) => {
      const { sim, body } = scene((s) => addBalloon(s, balloon(400, 270, scale), { label: "hot air balloon" }));
      const y = body.getPosition().y;
      run(sim, 1);
      return y - body.getPosition().y;
    };
    expect(riseIn(1.5)).toBeGreaterThan(riseIn(0.7) * 1.3);
  });

  it("turns itself upright, envelope on top", () => {
    const { sim, body } = scene((s) => {
      const b = addBalloon(s, balloon(400, 300), { label: "hot air balloon" });
      b?.setAngle(0.8); // start tilted by about 45°
      return b;
    });
    run(sim, 3);
    expect(Math.abs(body.getAngle())).toBeLessThan(0.2);
  });

  it("records its envelope size for the game", () => {
    const { body } = scene((s) => addBalloon(s, balloon(400, 300), { label: "hot air balloon" }));
    const data = body.getUserData() as FloatingPart & { label: string };
    expect(data.label).toBe("hot air balloon");
    expect(data.part).toBe("balloon");
    expect(data.sizeM).toBeGreaterThan(2);
  });
});

describe("parachute", () => {
  it("measures the canopy's width from the top half", () => {
    const canopy = parachuteCanopy(parachute(400, 50, 160))!;
    expect(canopy.width).toBeCloseTo(160, -1);
    expect(canopy.center[1]).toBeLessThan(50 + 80); // in the dome, above the strings
  });

  it("falls much more slowly than the same drawing without a canopy", () => {
    const fallIn = (withDrag: boolean) => {
      const strokes = parachute(400, 20, 120);
      const { sim, body } = scene((s) =>
        withDrag ? addParachute(s, strokes, { label: "parachute" }) : addDrawingBody(s.world, strokes, { label: "x" }));
      const y = body.getPosition().y;
      run(sim, 1);
      return body.getPosition().y - y;
    };
    expect(fallIn(true)).toBeLessThan(fallIn(false) / 2);
  });

  it("falls more slowly with a wider canopy", () => {
    const speedOf = (width: number) => {
      const { sim, body } = scene((s) => addParachute(s, parachute(400, 10, width), { label: "parachute" }));
      run(sim, 2); // long enough to reach a steady speed
      return body.getLinearVelocity().y;
    };
    const narrow = speedOf(60);
    const wide = speedOf(200);
    expect(wide).toBeLessThan(narrow / 2);
    expect(wide).toBeCloseTo(terminalSpeed(toMeters(200)), 0);
  });

  it("drifts sideways while falling, then stops when it lands", () => {
    const { sim, body } = scene((s) => addParachute(s, parachute(400, 10, 120), { label: "parachute" }));
    let drift = 0;
    for (let i = 0; i < 120; i++) {
      sim.step();
      drift = Math.max(drift, Math.abs(body.getLinearVelocity().x));
    }
    expect(drift).toBeGreaterThan(0.1);
    run(sim, 10);
    expect(body.getLinearVelocity().length()).toBeLessThan(0.1);
  });

  it("stays canopy-up while falling", () => {
    const { sim, body } = scene((s) => addParachute(s, parachute(400, 10, 140), { label: "parachute" }));
    run(sim, 2);
    expect(Math.abs(body.getAngle())).toBeLessThan(0.3);
  });
});
