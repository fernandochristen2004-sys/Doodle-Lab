import { describe, expect, it } from "vitest";
import type { Body } from "planck";
import type { Stroke } from "../ml/render";
import { addCannon, cannonAt, cannonSpeed, findBarrel, fireCannon, MAX_CANNONBALLS, type CannonPart } from "./cannon";
import { addBoundaries } from "./scene";
import { Simulation } from "./simulation";
import { toMeters } from "./units";

const W = 800;
const H = 450;

/** A barrel: a closed rectangle `length` x `width` px from (x, y), at `degrees` (positive = pointing up). */
function barrel(x: number, y: number, length: number, width: number, degrees: number): Stroke {
  const a = (-degrees * Math.PI) / 180; // y points down, so "up" is a negative angle
  const ux = Math.cos(a), uy = Math.sin(a);
  const vx = -uy, vy = ux; // across the barrel
  const corners = [[0, 0], [length, 0], [length, width], [0, width], [0, 0]];
  return [corners.map(([l, w]) => Math.round(x + l * ux + w * vx)), corners.map(([l, w]) => Math.round(y + l * uy + w * vy))];
}

function circle(cx: number, cy: number, r: number): Stroke {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= 24; i++) {
    xs.push(Math.round(cx + r * Math.cos((2.1 * Math.PI * i) / 24)));
    ys.push(Math.round(cy + r * Math.sin((2.1 * Math.PI * i) / 24)));
  }
  return [xs, ys];
}

/** A cannon pointing up and to the right at 30°, with a wheel under its back end. */
const cannon30 = [barrel(100, 380, 140, 34, 30), circle(115, 415, 22)];

function scene(strokes: Stroke[]) {
  let body: Body | null = null;
  const sim = new Simulation((world, s) => {
    addBoundaries(world, toMeters(W), toMeters(H));
    body = addCannon(s, strokes, { label: "cannon" });
  });
  return { sim, cannon: body as Body | null };
}

describe("finding the barrel", () => {
  it("aims along a tilted barrel, out of its higher end", () => {
    const b = findBarrel(cannon30)!;
    expect(b.muzzle[1]).toBeLessThan(b.breech[1]); // the muzzle is higher
    expect(b.muzzle[0]).toBeGreaterThan(b.breech[0]); // and to the right
    const angle = Math.atan2(b.breech[1] - b.muzzle[1], b.muzzle[0] - b.breech[0]) * (180 / Math.PI);
    expect(angle).toBeCloseTo(30, -1);
    expect(b.length).toBeCloseTo(140, -1);
  });

  it("uses the wheel to tell which way a level barrel points", () => {
    const wheelUnderLeft = findBarrel([barrel(200, 300, 150, 30, 0), circle(215, 345, 20)])!;
    expect(wheelUnderLeft.muzzle[0]).toBeGreaterThan(wheelUnderLeft.breech[0]); // fires right
    const wheelUnderRight = findBarrel([barrel(200, 300, 150, 30, 0), circle(335, 345, 20)])!;
    expect(wheelUnderRight.muzzle[0]).toBeLessThan(wheelUnderRight.breech[0]); // fires left
  });

  it("fires to the right when a level barrel has nothing under it", () => {
    const b = findBarrel([barrel(200, 300, 150, 30, 0)])!;
    expect(b.muzzle[0]).toBeGreaterThan(b.breech[0]);
  });

  it("fires faster from a longer barrel", () => {
    expect(cannonSpeed(4)).toBeGreaterThan(cannonSpeed(2));
    expect(cannonSpeed(100)).toBe(18); // capped
  });
});

describe("firing", () => {
  it("stays where it was drawn", () => {
    const { cannon } = scene(cannon30);
    expect(cannon!.isStatic()).toBe(true);
  });

  it("fires a cannonball out of the muzzle, along the barrel, at the barrel's speed", () => {
    const { sim, cannon } = scene(cannon30);
    const part = cannon!.getUserData() as CannonPart;
    const ball = fireCannon(sim, cannon!)!;
    const v = ball.getLinearVelocity();
    expect(v.length()).toBeCloseTo(cannonSpeed(toMeters(140)), 0);
    expect(Math.atan2(-v.y, v.x) * (180 / Math.PI)).toBeCloseTo(30, -1);
    expect(ball.getPosition().x).toBeCloseTo(part.muzzle[0], 3);
  });

  it("flies through its own cannon and lands far away", () => {
    const { sim, cannon } = scene(cannon30);
    const ball = fireCannon(sim, cannon!)!;
    for (let i = 0; i < 180; i++) sim.step();
    expect(ball.getPosition().x).toBeGreaterThan(toMeters(400)); // over half-way across the level
  });

  it("needs a moment to reload", () => {
    const { sim, cannon } = scene(cannon30);
    expect(fireCannon(sim, cannon!)).not.toBeNull();
    expect(fireCannon(sim, cannon!)).toBeNull(); // straight away: still reloading
    for (let i = 0; i < 30; i++) sim.step(); // 0.5 s
    expect(fireCannon(sim, cannon!)).not.toBeNull();
  });

  it(`keeps at most ${MAX_CANNONBALLS} cannonballs, removing the oldest`, () => {
    const { sim, cannon } = scene(cannon30);
    const first = fireCannon(sim, cannon!)!;
    for (let shot = 1; shot < MAX_CANNONBALLS + 3; shot++) {
      for (let i = 0; i < 30; i++) sim.step();
      fireCannon(sim, cannon!);
    }
    let balls = 0;
    for (let b = sim.world.getBodyList(); b; b = b.getNext()) {
      if ((b.getUserData() as { part?: string } | null)?.part === "cannonball") balls++;
    }
    expect(balls).toBe(MAX_CANNONBALLS);
    expect((cannon!.getUserData() as CannonPart).balls).not.toContain(first);
  });

  it("is found by a tap on or near it, but not by a tap far away", () => {
    const { sim, cannon } = scene(cannon30);
    expect(cannonAt(sim.world, toMeters(160), toMeters(360))).toBe(cannon);
    expect(cannonAt(sim.world, toMeters(600), toMeters(100))).toBeNull();
  });
});
