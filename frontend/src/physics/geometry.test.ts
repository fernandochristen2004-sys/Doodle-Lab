import { describe, expect, it } from "vitest";
import {
  boundingBox, closeLoop, closestPointOnSegment, convexHull, isClosed, isLineLike, pathLength, signedArea, simplify,
  type Point,
} from "./geometry";

/** Points around a circle; `gap` leaves part of it open. */
function circle(cx: number, cy: number, r: number, n = 40, gap = 0): Point[] {
  const pts: Point[] = [];
  const end = 2 * Math.PI - gap;
  for (let i = 0; i <= n; i++) {
    const t = (end * i) / n;
    pts.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
  }
  return pts;
}

describe("geometry", () => {
  it("measures path length and area", () => {
    expect(pathLength([[0, 0], [3, 4], [3, 10]])).toBe(11);
    const square: Point[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(Math.abs(signedArea(square))).toBe(100);
    expect(boundingBox(square)).toMatchObject({ width: 10, height: 10 });
  });

  it("simplify keeps corners and drops points on straight parts", () => {
    const wobblyLine: Point[] = Array.from({ length: 50 }, (_, i) => [i, i % 2 === 0 ? 0 : 0.5]);
    expect(simplify(wobblyLine, 2)).toEqual([[0, 0], [49, 0.5]]);

    const lShape: Point[] = [[0, 0], [5, 0], [10, 0], [10, 5], [10, 10]];
    expect(simplify(lShape, 1)).toEqual([[0, 0], [10, 0], [10, 10]]);
  });

  it("simplify reduces a hand-drawn circle to far fewer points but keeps its shape", () => {
    const round = circle(50, 50, 40, 200);
    const simple = simplify(round, 2);
    expect(simple.length).toBeLessThan(30);
    expect(simple.length).toBeGreaterThan(8);
  });

  it("isClosed accepts loops with small gaps (kids rarely close shapes exactly)", () => {
    expect(isClosed(circle(50, 50, 40))).toBe(true);
    expect(isClosed(circle(50, 50, 40, 40, 0.3))).toBe(true); // small gap
    expect(isClosed(circle(50, 50, 40, 40, 2.5))).toBe(false); // a "C" shape
    expect(isClosed([[0, 0], [100, 0], [100, 5]])).toBe(false); // too few points, a line
  });

  it("convexHull wraps points like a rubber band", () => {
    const hull = convexHull([[0, 0], [10, 0], [5, 5], [10, 10], [0, 10], [5, 2]]);
    expect(hull).toHaveLength(4); // the two inner points are dropped
    expect(Math.abs(signedArea(hull))).toBe(100);
  });

  it("isLineLike accepts long, fairly straight single strokes only", () => {
    const wobblyRamp: Point[] = Array.from({ length: 30 }, (_, i) => [i * 10, i * 4 + (i % 2) * 3]);
    expect(isLineLike([wobblyRamp])).toBe(true);
    expect(isLineLike([[[0, 0], [20, 5]]])).toBe(false); // too short
    expect(isLineLike([circle(50, 50, 40)])).toBe(false); // a loop
    const squiggle: Point[] = Array.from({ length: 30 }, (_, i) => [i * 3, i % 2 === 0 ? 0 : 25]);
    expect(isLineLike([squiggle])).toBe(false); // zigzags back and forth: much longer than its span
    expect(isLineLike([wobblyRamp, wobblyRamp])).toBe(false); // two strokes
  });

  it("finds the closest point on a segment", () => {
    expect(closestPointOnSegment([5, 5], [0, 0], [10, 0])).toEqual([5, 0]);
    expect(closestPointOnSegment([-5, 3], [0, 0], [10, 0])).toEqual([0, 0]); // clamped to the end
  });

  describe("closeLoop", () => {
    const area = (pts: Point[]) => Math.abs(signedArea(pts));

    it("closes a loop that stops a little short of its start", () => {
      const loop = closeLoop([[0, 0], [100, 0], [100, 100], [0, 100], [0, 8]])!;
      expect(area(loop)).toBeCloseTo(100 * 100, -2);
    });

    it("cuts off an overshoot that runs along the first edge", () => {
      const loop = closeLoop([[20, 0], [100, 0], [100, 100], [0, 100], [0, 0], [40, 0]])!;
      expect(area(loop)).toBeCloseTo(100 * 100, -2); // the square, without the extra bit
    });

    it("cuts off an overshoot that crosses the first edge", () => {
      const loop = closeLoop([[20, 0], [100, 0], [100, 100], [0, 100], [0, -30]])!;
      expect(area(loop)).toBeCloseTo(100 * 100, -2);
    });

    it("returns null for shapes that don't come back to the start", () => {
      expect(closeLoop([[0, 0], [100, 0], [100, 100], [0, 100]])).toBeNull(); // a "C"
      expect(closeLoop([[0, 0], [50, 10], [100, 0], [150, 10]])).toBeNull(); // a line
    });
  });
});
