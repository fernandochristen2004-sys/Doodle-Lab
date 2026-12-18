"use client";

import { useEffect, useRef } from "react";
import { drawWorld } from "@/physics/draw";
import type { DrawingInfo } from "@/physics/drawingBody";
import { FixedStepper, type Simulation } from "@/physics/simulation";
import type { CannonPart } from "@/physics/cannon";
import { drawSketchWorld } from "@/render/drawSketch";
import type { SpringPart } from "@/physics/spring";
import type { DrawingPart } from "@/physics/vehicle";
import { PIXELS_PER_METER, toMeters } from "@/physics/units";
import { gameLabel } from "@/ml/labels";
import type { Stroke } from "@/ml/render";

interface GameCanvasProps {
  simulation: Simulation;
  running: boolean;
  width: number; // canvas size in pixels
  height: number;
  strokes: Stroke[]; // the drawing in progress (not yet a physics body)
  onStrokesChange: (strokes: Stroke[]) => void;
  drawingEnabled: boolean;
  showParts?: boolean; // show detected parts: wheels, cannon aim, spring direction
  onTap?: (x: number, y: number) => void; // a tap while not drawing, in metres (fires cannons)
  physicsView?: boolean; // show the physics engine's shapes instead of the hand-drawn look
}

/**
 * One canvas for the whole game: shows the physics world, labels each drawn
 * object, and lets the player draw new objects straight into the world.
 */
export default function GameCanvas({ simulation, running, width, height, strokes, onStrokesChange,
  drawingEnabled, showParts = false, onTap, physicsView = false }: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const current = useRef<Stroke | null>(null); // the stroke under the pen right now
  const strokesRef = useRef(strokes); // latest strokes, readable from the animation loop
  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const stepper = new FixedStepper(() => simulation.step());
    let last = performance.now();
    let frame = 0;
    const loop = (now: number) => {
      const elapsed = (now - last) / 1000;
      last = now;
      if (running) stepper.advance(elapsed);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (physicsView) drawWorld(ctx, simulation.world, width, height);
      else drawSketchWorld(ctx, simulation.world, width, height);
      if (showParts) drawParts(ctx, simulation);
      drawLabels(ctx, simulation);
      const pen = current.current ? [...strokesRef.current, current.current] : strokesRef.current;
      drawPen(ctx, pen);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [simulation, running, width, height, showParts, physicsView]);

  function pointFrom(event: React.PointerEvent<HTMLCanvasElement>): [number, number] {
    const rect = event.currentTarget.getBoundingClientRect();
    return [
      Math.round(((event.clientX - rect.left) / rect.width) * width),
      Math.round(((event.clientY - rect.top) / rect.height) * height),
    ];
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingEnabled) {
      const [x, y] = pointFrom(event);
      onTap?.(toMeters(x), toMeters(y));
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const [x, y] = pointFrom(event);
    current.current = [[x], [y]];
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const stroke = current.current;
    if (!stroke) return;
    const [x, y] = pointFrom(event);
    const [xs, ys] = stroke;
    if (x === xs[xs.length - 1] && y === ys[ys.length - 1]) return;
    xs.push(x);
    ys.push(y);
  }

  function handlePointerUp() {
    if (!current.current) return;
    onStrokesChange([...strokes, current.current]);
    current.current = null;
  }

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height, touchAction: "none" }}
      className={`rounded-xl border-2 bg-white ${drawingEnabled ? "cursor-crosshair border-dashed border-slate-400" : "border-slate-300"}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    />
  );
}

/** The pen: strokes being drawn, before they become a physics object. */
function drawPen(ctx: CanvasRenderingContext2D, strokes: Stroke[]) {
  ctx.strokeStyle = "#0f172a";
  ctx.fillStyle = "#0f172a";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [xs, ys] of strokes) {
    ctx.beginPath();
    if (xs.length === 1) {
      ctx.arc(xs[0], ys[0], 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.moveTo(xs[0], ys[0]);
    for (let i = 1; i < xs.length; i++) ctx.lineTo(xs[i], ys[i]);
    ctx.stroke();
  }
}

/** A small "🚗 car" tag above every drawn object. */
function drawLabels(ctx: CanvasRenderingContext2D, simulation: Simulation) {
  ctx.font = "15px 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', sans-serif"; // a friendly, handwritten feel
  ctx.textAlign = "center";
  ctx.fillStyle = "#334155";
  for (let body = simulation.world.getBodyList(); body; body = body.getNext()) {
    const info = body.getUserData() as DrawingInfo | null;
    if (!info?.label) continue;
    let top = body.getPosition().y; // the highest point of the object (y grows downwards)
    let bottom = top;
    for (let f = body.getFixtureList(); f; f = f.getNext()) {
      top = Math.min(top, f.getAABB(0).lowerBound.y);
      bottom = Math.max(bottom, f.getAABB(0).upperBound.y);
    }
    const { emoji, name } = gameLabel(info.label);
    // A spring's launch arrow points up from it, so its name goes underneath instead
    const below = (info as { part?: string }).part === "spring";
    const y = below ? bottom * PIXELS_PER_METER + 18 : top * PIXELS_PER_METER - 8;
    ctx.fillText(`${emoji} ${name}`, body.getPosition().x * PIXELS_PER_METER, y);
  }
}

/** An arrow from (x, y) along (dx, dy) for `length` pixels, with a label at its tip. */
function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, length: number, label: string) {
  const tx = x + dx * length, ty = y + dy * length;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(tx, ty);
  ctx.stroke();
  ctx.save();
  ctx.setLineDash([]);
  ctx.beginPath(); // the arrowhead
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - 10 * dx + 6 * dy, ty - 10 * dy - 6 * dx);
  ctx.lineTo(tx - 10 * dx - 6 * dy, ty - 10 * dy + 6 * dx);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillText(label, tx + dx * 14, ty + dy * 14 + 4);
}

/**
 * Part detection overlay: a dashed orange ring and the radius on every wheel,
 * the aim and power of every cannon, and the launch direction of every spring.
 */
function drawParts(ctx: CanvasRenderingContext2D, simulation: Simulation) {
  ctx.save();
  ctx.strokeStyle = "#ea580c";
  ctx.fillStyle = "#ea580c";
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.font = "11px sans-serif";
  ctx.textAlign = "center";
  for (let body = simulation.world.getBodyList(); body; body = body.getNext()) {
    const data = body.getUserData() as DrawingPart | CannonPart | SpringPart | null;
    if (data?.part === "cannon") {
      const [mx, my] = data.muzzle;
      arrow(ctx, mx * PIXELS_PER_METER, my * PIXELS_PER_METER, data.direction[0], data.direction[1],
        data.speed * 3, `${data.speed.toFixed(0)} m/s`);
      continue;
    }
    if (data?.part === "spring") {
      const p = body.getPosition();
      arrow(ctx, p.x * PIXELS_PER_METER, p.y * PIXELS_PER_METER, data.direction[0], data.direction[1],
        data.launchSpeed * 3, `${data.launchSpeed.toFixed(0)} m/s`);
      continue;
    }
    const part = data;
    if (part?.part !== "wheel") continue;
    const x = body.getPosition().x * PIXELS_PER_METER;
    const y = body.getPosition().y * PIXELS_PER_METER;
    const r = part.radius * PIXELS_PER_METER;
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillText(`r ${part.radius.toFixed(2)} m`, x, y + r + 16);
  }
  ctx.restore();
}
