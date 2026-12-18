/**
 * The hand-drawn look: draws the world as black doodles on a white canvas, using
 * Rough.js (which turns lines and shapes into sketchy, hand-drawn strokes).
 *
 * - Drawn objects show the player's OWN strokes, moving and turning with their
 *   physics bodies (see sketch.ts). Outlines only, no coloring in: it should look
 *   like the doodle the player drew.
 * - Things nobody drew (the floor and walls, cannonballs) are sketched from their
 *   physics shapes, in the same ink.
 * - One ink color for now. Colors are planned for later, so every color decision
 *   lives in this file (INK) and nowhere else.
 *
 * Rough.js adds randomness to every line. Generating it every frame would make
 * the drawing wobble, so each sketch is generated ONCE with a fixed seed and the
 * result is cached and redrawn each frame (just a translate + rotate).
 */
import type { Body, ChainShape, CircleShape, EdgeShape, Fixture, PolygonShape, World } from "planck";
import rough from "roughjs";
import type { Drawable, Options } from "roughjs/bin/core";
import type { RoughCanvas } from "roughjs/bin/canvas";
import type { RoughGenerator } from "roughjs/bin/generator";
import { PIXELS_PER_METER } from "../physics/units";
import { getSketch, type Sketch } from "./sketch";

const CANVAS = "#ffffff"; // plain white
export const INK = "#111111"; // black (nearly: pure black looks harsh on screens)
const BASE: Options = { roughness: 1.1, bowing: 0.8, strokeWidth: 2.5, stroke: INK };

let generator: RoughGenerator | null = null;
const gen = () => (generator ??= rough.generator());

const sketchCache = new WeakMap<Sketch, Drawable[]>();
const fixtureCache = new WeakMap<Fixture, Drawable>();

const px = (m: number) => m * PIXELS_PER_METER;

/** Rough.js drawables for a sketch, in pixels around the body's origin (made once). */
function sketchDrawables(sketch: Sketch): Drawable[] {
  let drawables = sketchCache.get(sketch);
  if (drawables) return drawables;
  drawables = sketch.lines.map((line, i) => {
    const points = line.points.map(([x, y]) => [px(x), px(y)] as [number, number]);
    const options: Options = { ...BASE, seed: sketch.seed + i };
    if (points.length === 1) return gen().circle(points[0][0], points[0][1], 5, { ...options, fill: INK, fillStyle: "solid" }); // a dot
    return line.closed ? gen().polygon(points, options) : gen().linearPath(points, options);
  });
  sketchCache.set(sketch, drawables);
  return drawables;
}

/** A rough drawable for a physics shape nobody drew (floor, walls, cannonballs), made once. */
function fixtureDrawable(fixture: Fixture, seed: number): Drawable | null {
  const cached = fixtureCache.get(fixture);
  if (cached) return cached;
  const shape = fixture.getShape();
  const isBall = fixture.getBody().isDynamic();
  const options: Options = { ...BASE, seed, strokeWidth: isBall ? 2 : 3 };
  let drawable: Drawable | null = null;
  switch (shape.getType()) {
    case "circle": {
      const c = (shape as CircleShape).getCenter();
      const d = px((shape as CircleShape).getRadius() * 2);
      drawable = gen().circle(px(c.x), px(c.y), d, { ...options, fill: INK, fillStyle: "solid" }); // cannonballs: solid ink
      break;
    }
    case "edge": {
      const e = shape as EdgeShape;
      drawable = gen().line(px(e.m_vertex1.x), px(e.m_vertex1.y), px(e.m_vertex2.x), px(e.m_vertex2.y), options);
      break;
    }
    case "polygon": {
      const p = shape as PolygonShape;
      drawable = gen().polygon(p.m_vertices.slice(0, p.m_count).map((v) => [px(v.x), px(v.y)] as [number, number]), options);
      break;
    }
    case "chain": {
      const c = shape as ChainShape;
      drawable = gen().linearPath(c.m_vertices.map((v) => [px(v.x), px(v.y)] as [number, number]), options);
      break;
    }
  }
  if (drawable) fixtureCache.set(fixture, drawable);
  return drawable;
}

/** A plain white canvas. */
function drawCanvas(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.fillStyle = CANVAS;
  ctx.fillRect(0, 0, width, height);
}

function drawBody(ctx: CanvasRenderingContext2D, canvas: RoughCanvas, body: Body, seed: number) {
  const sketch = getSketch(body);
  const pos = body.getPosition();
  ctx.save();
  ctx.translate(px(pos.x), px(pos.y));
  ctx.rotate(body.getAngle());
  if (sketch) {
    for (const drawable of sketchDrawables(sketch)) canvas.draw(drawable);
  } else {
    let i = 0;
    for (let f = body.getFixtureList(); f; f = f.getNext()) {
      const drawable = fixtureDrawable(f, seed + i++);
      if (drawable) canvas.draw(drawable);
    }
  }
  ctx.restore();
}

/** Draw the whole world in the hand-drawn style. */
export function drawSketchWorld(ctx: CanvasRenderingContext2D, world: World, width: number, height: number): void {
  drawCanvas(ctx, width, height);
  const canvas = rough.canvas(ctx.canvas); // draws through the same context (and its transform)
  let seed = 1;
  // Static things (floor, ramps, springs, cannons) first, so moving objects are drawn on top
  for (const wantStatic of [true, false]) {
    for (let body = world.getBodyList(); body; body = body.getNext()) {
      if (body.isStatic() === wantStatic) drawBody(ctx, canvas, body, seed);
      seed += 10;
    }
  }
}
