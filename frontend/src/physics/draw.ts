/**
 * Debug renderer: draws every body in a Planck.js world onto a canvas, so we can
 * see exactly what the physics engine sees. (The hand-drawn look comes later;
 * this view stays useful for debugging.)
 */
import type { Body, ChainShape, CircleShape, EdgeShape, PolygonShape, World } from "planck";
import { PIXELS_PER_METER } from "./units";

const COLORS = {
  static: "#475569", // ground, ramps
  dynamic: "#2563eb", // moving objects
  sleeping: "#93c5fd", // objects at rest (the engine stops simulating them to save work)
};

export function drawWorld(ctx: CanvasRenderingContext2D, world: World, widthPx: number, heightPx: number): void {
  ctx.clearRect(0, 0, widthPx, heightPx);
  ctx.save();
  ctx.scale(PIXELS_PER_METER, PIXELS_PER_METER); // draw in metres from here on
  ctx.lineWidth = 2 / PIXELS_PER_METER;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  for (let body = world.getBodyList(); body; body = body.getNext()) {
    drawBody(ctx, body);
  }
  ctx.restore();
}

function drawBody(ctx: CanvasRenderingContext2D, body: Body): void {
  const color = body.isStatic() ? COLORS.static : body.isAwake() ? COLORS.dynamic : COLORS.sleeping;
  ctx.strokeStyle = color;
  ctx.fillStyle = `${color}33`; // same color, mostly transparent

  const pos = body.getPosition();
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(body.getAngle());

  for (let fixture = body.getFixtureList(); fixture; fixture = fixture.getNext()) {
    const shape = fixture.getShape();
    ctx.beginPath();
    switch (shape.getType()) {
      case "circle": {
        const circle = shape as CircleShape;
        const c = circle.getCenter();
        const r = circle.getRadius();
        ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.moveTo(c.x, c.y); // a radius line, so you can see it roll
        ctx.lineTo(c.x + r, c.y);
        break;
      }
      case "polygon": {
        // Planck has no public getter for polygon/edge/chain points; m_vertices is
        // what its own debug renderer (testbed) reads.
        const polygon = shape as PolygonShape;
        const vertices = polygon.m_vertices.slice(0, polygon.m_count);
        vertices.forEach((v, i) => (i === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y)));
        ctx.closePath();
        ctx.fill();
        break;
      }
      case "edge": {
        const edge = shape as EdgeShape;
        ctx.moveTo(edge.m_vertex1.x, edge.m_vertex1.y);
        ctx.lineTo(edge.m_vertex2.x, edge.m_vertex2.y);
        break;
      }
      case "chain": {
        const vertices = (shape as ChainShape).m_vertices;
        vertices.forEach((v, i) => (i === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y)));
        break;
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}
