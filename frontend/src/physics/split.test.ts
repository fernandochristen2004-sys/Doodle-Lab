import { describe, expect, it } from "vitest";
import type { Stroke } from "../ml/render";
import { isRampLike, splitDrawing } from "./split";

function circle(cx: number, cy: number, r: number, n = 30): Stroke {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = ((2 * Math.PI + 0.2) * i) / n;
    xs.push(Math.round(cx + r * Math.cos(t)));
    ys.push(Math.round(cy + r * Math.sin(t)));
  }
  return [xs, ys];
}

/** A car whose wheels' bottoms are at y = baseY. */
function car(x0: number, baseY: number): Stroke[] {
  const top = baseY - 20;
  return [
    [[x0, x0 + 150, x0 + 150, x0 + 110, x0 + 95, x0 + 45, x0 + 30, x0, x0],
      [top, top, top - 35, top - 35, top - 60, top - 60, top - 35, top - 35, top]],
    circle(x0 + 35, baseY - 18, 18),
    circle(x0 + 115, baseY - 18, 18),
  ];
}

const ramp: Stroke = [[20, 300, 600, 780], [300, 330, 380, 420]];
const hill: Stroke = [ // an arch, open at the bottom (bends ~1.6x: not a ramp)
  Array.from({ length: 25 }, (_, i) => Math.round(600 + 150 * Math.cos(Math.PI - (i / 24) * Math.PI))),
  Array.from({ length: 25 }, (_, i) => Math.round(440 - 110 * Math.sin((i / 24) * Math.PI))),
];

describe("splitDrawing", () => {
  it("separates a ramp from a car drawn standing on it", () => {
    const result = splitDrawing([ramp, ...car(100, 310)]);
    expect(result.ramps).toEqual([ramp]);
    expect(result.objects).toHaveLength(1);
    expect(result.objects[0]).toHaveLength(3); // body + 2 wheels stay together
  });

  it("separates a hill drawn away from a truck, but as an object, not a ramp", () => {
    const result = splitDrawing([...car(60, 440), hill]);
    expect(result.ramps).toHaveLength(0); // curved lines are not ramps
    expect(result.objects).toHaveLength(2); // the truck, and the hill on its own
  });

  it("turns two cars drawn on one ramp into two separate cars", () => {
    const result = splitDrawing([ramp, ...car(80, 306), ...car(450, 360)]);
    expect(result.ramps).toHaveLength(1);
    expect(result.objects).toHaveLength(2);
  });

  it("separates a car and a spring standing far apart on one long ramp", () => {
    // Together they span almost the whole ramp, but each one is much narrower than it
    const spring: Stroke = [[580, 610, 640, 670, 700, 730, 760], [377, 320, 389, 330, 402, 345, 415]];
    const result = splitDrawing([ramp, ...car(80, 306), spring]);
    expect(result.ramps).toEqual([ramp]);
    expect(result.objects).toHaveLength(2); // the car, and the spring
  });

  it("keeps wheels drawn with a small gap, but separates a circle drawn far away", () => {
    const body = car(100, 300)[0];
    expect(splitDrawing([body, circle(135, 300, 15), circle(215, 300, 15)]).objects).toHaveLength(1); // ~5 px gaps
    expect(splitDrawing([...car(100, 300), circle(500, 280, 20)]).objects).toHaveLength(2); // a ball, 230 px away
  });

  it("keeps a parachutist hanging below the canopy (strings not quite touching)", () => {
    const canopy: Stroke = [[100, 150, 200, 250, 300], [100, 60, 50, 60, 100]];
    const strings: Stroke[] = [[[120, 190], [125, 200]], [[280, 210], [125, 200]]]; // start ~25 px below
    const person = circle(200, 215, 12);
    expect(splitDrawing([canopy, ...strings, person]).objects).toHaveLength(1);
  });

  it("does not turn a line inside an object (a car window) into a ramp", () => {
    const body: Stroke = [[30, 400, 400, 30, 30], [140, 140, 230, 230, 140]];
    const windowLine: Stroke = [[150, 340], [190, 190]]; // long and straight, but inside the car
    const result = splitDrawing([body, windowLine, circle(120, 260, 30), circle(320, 260, 30)]);
    expect(result.ramps).toHaveLength(0);
    expect(result.objects).toHaveLength(1);
  });

  it("makes a lone long line a ramp, but not a zigzag or a short stick", () => {
    expect(splitDrawing([ramp]).ramps).toHaveLength(1);
    const zigzag: Stroke = [[100, 140, 180, 220, 260, 300], [200, 120, 200, 120, 200, 120]];
    expect(splitDrawing([zigzag]).ramps).toHaveLength(0);
    expect(splitDrawing([[[100, 160], [200, 200]]]).ramps).toHaveLength(0); // 60 px: a stick
  });
});

describe("isRampLike", () => {
  it("accepts nearly straight, wobbly lines, but not hills, loops or wiggly lines", () => {
    expect(isRampLike([[0, 0], [300, 100]])).toBe(true);
    const wobbly = Array.from({ length: 30 }, (_, i) => [i * 15, 200 + 3 * Math.sin(i)] as [number, number]);
    expect(isRampLike(wobbly)).toBe(true);
    const arch = hill[0].map((x, i) => [x, hill[1][i]] as [number, number]);
    expect(isRampLike(arch)).toBe(false);
    const loop = circle(200, 200, 80);
    expect(isRampLike(loop[0].map((x, i) => [x, loop[1][i]] as [number, number]))).toBe(false);
  });
});
