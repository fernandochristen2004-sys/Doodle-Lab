"use client";

import { useEffect, useRef } from "react";
import { drawWorld } from "@/physics/draw";
import type { DrawingInfo } from "@/physics/drawingBody";
import { FixedStepper, type Simulation } from "@/physics/simulation";
import { PIXELS_PER_METER } from "@/physics/units";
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
}

/**
 * One canvas for the whole game: shows the physics world, labels each drawn
 * object, and lets the player draw new objects straight into the world.
 */
export default function GameCanvas({ simulation, running, width, height, strokes, onStrokesChange,
  drawingEnabled }: GameCanvasProps) {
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
      drawWorld(ctx, simulation.world, width, height);
      drawLabels(ctx, simulation);
      const pen = current.current ? [...strokesRef.current, current.current] : strokesRef.current;
      drawPen(ctx, pen);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [simulation, running, width, height]);

  function pointFrom(event: React.PointerEvent<HTMLCanvasElement>): [number, number] {
    const rect = event.currentTarget.getBoundingClientRect();
    return [
      Math.round(((event.clientX - rect.left) / rect.width) * width),
      Math.round(((event.clientY - rect.top) / rect.height) * height),
    ];
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingEnabled) return;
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
  ctx.font = "14px sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "#334155";
  for (let body = simulation.world.getBodyList(); body; body = body.getNext()) {
    const info = body.getUserData() as DrawingInfo | null;
    if (!info?.label) continue;
    let top = body.getPosition().y; // the highest point of the object (y grows downwards)
    for (let f = body.getFixtureList(); f; f = f.getNext()) top = Math.min(top, f.getAABB(0).lowerBound.y);
    const { emoji, name } = gameLabel(info.label);
    ctx.fillText(`${emoji} ${name}`, body.getPosition().x * PIXELS_PER_METER, top * PIXELS_PER_METER - 8);
  }
}
