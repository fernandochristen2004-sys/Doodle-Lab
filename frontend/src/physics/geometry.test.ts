import { describe, expect, it } from "vitest";
import { boundingBox, isClosed, pathLength, signedArea, simplify, type Point } from "./geometry";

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
});
