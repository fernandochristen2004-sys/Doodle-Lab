import { describe, expect, it } from "vitest";
import { detectWheels, fitCircle, looksLikeBoard, minAreaRect, polygonCentroid, roundness } from "./parts";
import type { Point } from "./geometry";
import type { Stroke } from "../ml/render";

/**
 * A hand-drawn-ish circle with optional wobble and overshoot past the start.
 * The wobble changes smoothly around the circle, like a real hand (not random spikes).
 */
function circle(cx: number, cy: number, r: number, wobble = 0, overshoot = 0.2, n = 36): Stroke {
  const xs: number[] = [];
  const ys: number[] = [];
  let seed = Math.round(cx * 7 + cy * 13 + r);
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let noise = 0;
  for (let i = 0; i <= n; i++) {
    const t = ((2 * Math.PI + overshoot) * i) / n;
    noise = 0.7 * noise + 0.6 * wobble * (rand() * 2 - 1); // smooth wobble of about ±wobble
    const rr = r * (1 + noise);
    xs.push(Math.round(cx + rr * Math.cos(t)));
    ys.push(Math.round(cy + rr * Math.sin(t)));
  }
  return [xs, ys];
}

const carBody: Stroke = [[100, 380, 380, 300, 260, 170, 140, 100, 100], [200, 200, 140, 140, 100, 100, 140, 140, 200]];

describe("roundness and centroid", () => {
  it("scores a circle near 1 and a square near 0.79", () => {
    const toPts = ([xs, ys]: Stroke): Point[] => xs.map((x, i) => [x, ys[i]] as Point);
    expect(roundness(toPts(circle(0, 0, 100, 0, 0, 100)).slice(0, -1))).toBeGreaterThan(0.99);
    expect(roundness([[0, 0], [10, 0], [10, 10], [0, 10]])).toBeCloseTo(Math.PI / 4, 3);
    expect(roundness([[0, 0], [100, 0], [100, 5], [0, 5]])).toBeLessThan(0.2); // long and thin
  });

  it("finds the balance point of a shape", () => {
    expect(polygonCentroid([[0, 0], [10, 0], [10, 10], [0, 10]])).toEqual([5, 5]);
  });
});

describe("detectWheels", () => {
  it("finds the two wheels of a car, with their centers and sizes", () => {
    const wheels = detectWheels([carBody, circle(160, 215, 35), circle(320, 215, 25)]);
    expect(wheels).toHaveLength(2);
    expect(wheels[0].center[0]).toBeCloseTo(160, -1); // sorted left to right
    expect(wheels[0].radius).toBeCloseTo(35, -1);
    expect(wheels[1].radius).toBeCloseTo(25, -1);
    expect(wheels.map((w) => w.strokeIndex)).toEqual([1, 2]);
  });

  it("ignores a round window high up on the car", () => {
    const wheels = detectWheels([carBody, circle(215, 120, 12), circle(160, 215, 35), circle(320, 215, 35)]);
    expect(wheels).toHaveLength(2);
    expect(wheels.every((w) => w.center[1] > 200)).toBe(true);
  });

  it("finds the big wheels of a bicycle", () => {
    const frame: Stroke = [[150, 230, 330, 250, 150], [260, 180, 260, 260, 260]];
    const wheels = detectWheels([frame, circle(150, 260, 60), circle(330, 260, 60)]);
    expect(wheels).toHaveLength(2);
  });

  it("counts a hubcap drawn inside a wheel as part of that wheel", () => {
    const wheels = detectWheels([carBody, circle(160, 215, 35), circle(160, 215, 12), circle(320, 215, 35)]);
    expect(wheels).toHaveLength(2);
    expect(wheels[0].radius).toBeCloseTo(35, -1);
  });

  it("accepts wobbly hand-drawn wheels and measures their lumpiness", () => {
    const smooth = detectWheels([carBody, circle(160, 215, 35), circle(320, 215, 35)]);
    const lumpy = detectWheels([carBody, circle(160, 215, 35, 0.15), circle(320, 215, 35, 0.15)]);
    expect(lumpy).toHaveLength(2);
    expect(lumpy[0].lumpiness).toBeGreaterThan(smooth[0].lumpiness);
  });

  it("does not find wheels in a lone circle (that's a ball) or in a short curve", () => {
    expect(detectWheels([circle(200, 200, 80)])).toHaveLength(0);
    const shortArc = circle(160, 215, 35, 0, -4.6); // only ~95° of a circle
    expect(detectWheels([carBody, shortArc])).toHaveLength(0);
  });

  it("accepts an open C-shaped wheel (people often don't close their wheels)", () => {
    const openC = circle(160, 215, 35, 0, -2.5); // about 215° of a circle
    expect(detectWheels([carBody, openC])).toHaveLength(1);
  });

  it("finds U-shaped wheels hanging from the body (the body's edge is the wheel's top)", () => {
    const u = (cx: number): Stroke => [
      Array.from({ length: 19 }, (_, i) => Math.round(cx + 30 * Math.cos((i / 18) * Math.PI))),
      Array.from({ length: 19 }, (_, i) => Math.round(200 + 30 * Math.sin((i / 18) * Math.PI))),
    ];
    const wheels = detectWheels([carBody, u(160), u(320)]);
    expect(wheels).toHaveLength(2);
    expect(wheels[0].radius).toBeCloseTo(30, -1);
    expect(wheels[0].center[1]).toBeCloseTo(200, -1); // the U's center is on the body's bottom edge
  });

  it("ignores round decorations that don't reach the bottom of the drawing", () => {
    const door = circle(240, 175, 10); // a round handle in the middle of the car
    const wheels = detectWheels([carBody, door, circle(160, 215, 35), circle(320, 215, 35)]);
    expect(wheels.map((w) => w.strokeIndex)).toEqual([2, 3]);
  });

  it("finds the wheels of a skateboard drawn tilted", () => {
    // A deck from bottom-left to top-right; each wheel sits the same distance under the
    // deck's lower edge, measured at right angles to the deck
    const deck: Stroke = [[100, 400, 410, 110, 100], [300, 150, 170, 320, 300]];
    const wheels = detectWheels([deck, circle(141, 322, 12), circle(393, 196, 12)]);
    expect(wheels).toHaveLength(2);
  });

  it("allows a square wheel (it will ride bumpy) but not a long thin loop", () => {
    const squareWheel: Stroke = [[140, 180, 180, 140, 140], [195, 195, 235, 235, 195]];
    const flatLoop: Stroke = [[120, 360, 360, 120, 120], [210, 210, 222, 222, 210]];
    expect(detectWheels([carBody, squareWheel])).toHaveLength(1);
    expect(detectWheels([carBody, flatLoop])).toHaveLength(0);
  });
});

describe("fitCircle and minAreaRect", () => {
  it("fits a full circle and a half circle exactly", () => {
    const pts = (from: number, to: number): Point[] =>
      Array.from({ length: 30 }, (_, i) => {
        const t = from + ((to - from) * i) / 29;
        return [50 + 20 * Math.cos(t), 80 + 20 * Math.sin(t)] as Point;
      });
    const full = fitCircle(pts(0, 2 * Math.PI))!;
    expect(full.center[0]).toBeCloseTo(50, 6);
    expect(full.radius).toBeCloseTo(20, 6);
    const half = fitCircle(pts(0, Math.PI))!;
    expect(half.center[1]).toBeCloseTo(80, 6);
    expect(half.arcDegrees).toBeCloseTo(180, 0);
    expect(half.error).toBeLessThan(1e-9);
  });

  it("returns null for points on a straight line", () => {
    expect(fitCircle([[0, 0], [10, 10], [20, 20], [30, 30]])).toBeNull();
  });

  it("measures a tilted rectangle along its own direction", () => {
    const angle = Math.PI / 6; // 30°
    const corners: Point[] = [[0, 0], [100, 0], [100, 20], [0, 20]].map(([x, y]) =>
      [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)] as Point);
    const rect = minAreaRect(corners);
    expect(rect.length).toBeCloseTo(100, 6);
    expect(rect.width).toBeCloseTo(20, 6);
    expect(rect.angle).toBeCloseTo(angle, 6);
  });
});

describe("looksLikeBoard", () => {
  it("is true for a long flat drawing and false for a cup or a box", () => {
    const deck: Stroke = [[100, 400, 400, 100, 100], [200, 200, 230, 230, 200]];
    const cup: Stroke = [[100, 110, 190, 200], [100, 250, 250, 100]];
    const box: Stroke = [[100, 200, 200, 100, 100], [100, 100, 200, 200, 100]];
    expect(looksLikeBoard([deck])).toBe(true);
    expect(looksLikeBoard([cup])).toBe(false);
    expect(looksLikeBoard([box])).toBe(false);
  });

  it("works for a tilted board, and ignores a big wheel that makes the drawing taller", () => {
    const tilted: Stroke = [[100, 400, 410, 110, 100], [300, 150, 170, 320, 300]];
    expect(looksLikeBoard([tilted])).toBe(true);
    // Deck 300 x 20 px plus a wheel hanging 120 px below: the whole drawing is only 2:1
    const flatDeck: Stroke = [[100, 400, 400, 100, 100], [200, 200, 220, 220, 200]];
    expect(looksLikeBoard([flatDeck, circle(250, 270, 50)])).toBe(true);
  });
});
