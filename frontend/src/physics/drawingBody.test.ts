import { describe, expect, it } from "vitest";
import type { Body, PolygonShape } from "planck";
import { addDrawingBody } from "./drawingBody";
import { addBoundaries } from "./scene";
import { Simulation } from "./simulation";
import { toMeters } from "./units";
import type { Stroke } from "../ml/render";
import parity from "../ml/parity_samples.json";

const W = 800; // test room in pixels
const H = 450;

function circleStroke(cx: number, cy: number, r: number, n = 30): Stroke {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= n; i++) {
    xs.push(Math.round(cx + r * Math.cos((2 * Math.PI * i) / n)));
    ys.push(Math.round(cy + r * Math.sin((2 * Math.PI * i) / n)));
  }
  return [xs, ys];
}

function fixtureTypes(body: Body): string[] {
  const types: string[] = [];
  for (let f = body.getFixtureList(); f; f = f.getNext()) types.push(f.getShape().getType());
  return types;
}

/** Is every polygon fixture convex? (The engine requires it.) */
function allConvex(body: Body): boolean {
  for (let f = body.getFixtureList(); f; f = f.getNext()) {
    const shape = f.getShape();
    if (shape.getType() !== "polygon") continue;
    const p = shape as PolygonShape;
    const v = p.m_vertices.slice(0, p.m_count);
    let sign = 0;
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length], c = v[(i + 2) % v.length];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) < 1e-9) continue;
      if (sign === 0) sign = Math.sign(cross);
      else if (Math.sign(cross) !== sign) return false;
    }
  }
  return true;
}

/** Drop the drawing into a room and simulate 10 seconds. Returns the body. */
function dropAndSettle(strokes: Stroke[]) {
  let body: Body | null = null;
  const sim = new Simulation((world) => {
    addBoundaries(world, toMeters(W), toMeters(H));
    body = addDrawingBody(world, strokes, { label: "test" });
  });
  for (let i = 0; i < 600; i++) sim.step();
  return body as Body | null;
}

describe("addDrawingBody", () => {
  it("turns a closed loop into filled shapes and an open line into thick segments", () => {
    const sim = new Simulation(() => {});
    const ball = addDrawingBody(sim.world, [circleStroke(200, 200, 40)], { label: "circle" })!;
    expect(fixtureTypes(ball).every((t) => t === "polygon")).toBe(true);
    expect(ball.getMass()).toBeGreaterThan(0);

    const line = addDrawingBody(sim.world, [[[100, 200, 300], [100, 150, 100]]], { label: "line" })!;
    expect(fixtureTypes(line)).toEqual(["polygon", "polygon"]); // one thin box per segment
  });

  it("splits a concave loop (an L shape) into convex pieces", () => {
    const sim = new Simulation(() => {});
    const lShape: Stroke = [[100, 300, 300, 160, 160, 100, 100], [100, 100, 160, 160, 300, 300, 100]];
    const body = addDrawingBody(sim.world, [lShape], { label: "L" })!;
    expect(fixtureTypes(body).length).toBeGreaterThanOrEqual(2);
    expect(allConvex(body)).toBe(true);
  });

  it("fills a loop that crosses itself (a figure 8, a messy scribble) using its outline", () => {
    const sim = new Simulation(() => {});
    const eight: Stroke = [[100, 200, 200, 100, 100], [100, 200, 100, 200, 100]];
    const body = addDrawingBody(sim.world, [eight], { label: "8" })!;
    expect(fixtureTypes(body).every((t) => t === "polygon")).toBe(true);
    expect(allConvex(body)).toBe(true);
    // Filled 100 x 100 px outline = 2.5 x 2.5 m = 6.25 m², times wood density 1
    expect(body.getMass()).toBeGreaterThan(5);
  });

  it("turns a dot inside a drawing into a small circle (like an eye)", () => {
    const sim = new Simulation(() => {});
    const face = addDrawingBody(sim.world, [circleStroke(200, 200, 60), [[180], [185]]], { label: "face" })!;
    expect(fixtureTypes(face)).toContain("circle");
  });

  it("returns no body for an empty drawing or a lone dot (an accidental tap)", () => {
    const sim = new Simulation(() => {});
    expect(addDrawingBody(sim.world, [], { label: "empty" })).toBeNull();
    expect(addDrawingBody(sim.world, [[[50], [50]]], { label: "dot" })).toBeNull();
  });

  it("makes static drawings (ramps) fixed lines that follow the stroke", () => {
    const sim = new Simulation(() => {});
    const ramp = addDrawingBody(sim.world, [[[0, 100, 200], [100, 150, 220]]], { label: "line" }, { isStatic: true })!;
    expect(ramp.isStatic()).toBe(true);
    expect(fixtureTypes(ramp)).toEqual(["chain"]);
  });

  it("fills a square whose end overshoots its start (instead of making a hollow frame)", () => {
    const sim = new Simulation(() => {});
    // Starts at (120, 100), goes round the square and runs past the start to (160, 100)
    const overshoot: Stroke = [[120, 300, 300, 100, 100, 160], [100, 100, 300, 300, 100, 100]];
    const body = addDrawingBody(sim.world, [overshoot], { label: "box" })!;
    const types = fixtureTypes(body);
    expect(types.every((t) => t === "polygon")).toBe(true);
    expect(types.length).toBeLessThanOrEqual(2); // a filled square, not 5 thin line pieces
    expect(body.getMass()).toBeGreaterThan(20); // solid: about 5 x 5 m of wood
  });

  it("ignores tiny accidental marks", () => {
    const sim = new Simulation(() => {});
    expect(addDrawingBody(sim.world, [[[100, 104, 108], [100, 103, 100]]], { label: "x" })).toBeNull();
  });

  it("keeps the label so the game knows what the body is", () => {
    const sim = new Simulation(() => {});
    const body = addDrawingBody(sim.world, [circleStroke(100, 100, 30)], { label: "circle" })!;
    expect(body.getUserData()).toEqual({ label: "circle" });
  });

  it("a drawn car falls and rests on the floor without exploding", () => {
    const car: Stroke[] = [
      [[100, 380, 380, 300, 260, 170, 140, 100, 100], [200, 200, 140, 140, 100, 100, 140, 140, 200]],
      circleStroke(160, 215, 35),
      circleStroke(320, 215, 35),
    ];
    const body = dropAndSettle(car)!;
    expect(body).not.toBeNull();
    const p = body.getPosition();
    expect(p.y).toBeLessThan(toMeters(H)); // still inside the room
    expect(p.y).toBeGreaterThan(toMeters(H) - 4); // fell to the floor
    expect(body.getLinearVelocity().length()).toBeLessThan(0.5);
  });

  // Real Quick, Draw! drawings (from the parity samples) must all become stable bodies
  for (const [i, sample] of parity.samples.entries()) {
    it(`real drawing ${i} (${sample.label}) becomes a body that settles inside the room`, () => {
      const body = dropAndSettle(sample.strokes as Stroke[])!;
      expect(body).not.toBeNull();
      expect(allConvex(body)).toBe(true);
      const p = body.getPosition();
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(toMeters(W));
      expect(p.y).toBeLessThan(toMeters(H));
    });
  }
});
