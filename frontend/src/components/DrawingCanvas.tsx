"use client";

import { useEffect, useRef } from "react";
import type { Stroke } from "@/ml/render";

interface DrawingCanvasProps {
  strokes: Stroke[];
  onChange: (strokes: Stroke[]) => void;
  width?: number;
  height?: number;
}

/**
 * A canvas you draw on with a mouse, finger or pen.
 * Each stroke (pen down -> pen up) is recorded as [xs, ys] in canvas pixels,
 * the same format as the Quick, Draw! training data.
 */
export default function DrawingCanvas({ strokes, onChange, width = 480, height = 360 }: DrawingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const current = useRef<Stroke | null>(null); // stroke being drawn right now

  // Redraw everything whenever the strokes change (clear, undo, new stroke)
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    // Sharp lines on high-DPI screens: bigger backing store, same CSS size
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, width, height);
    for (const stroke of strokes) drawStroke(ctx, stroke);
  }, [strokes, width, height]);

  function pointFrom(event: React.PointerEvent<HTMLCanvasElement>): [number, number] {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * width;
    const y = ((event.clientY - rect.top) / rect.height) * height;
    return [Math.round(x), Math.round(y)];
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId); // keep the stroke if the pointer leaves
    const [x, y] = pointFrom(event);
    current.current = [[x], [y]];
    const ctx = event.currentTarget.getContext("2d");
    if (ctx) drawStroke(ctx, current.current);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const stroke = current.current;
    if (!stroke) return;
    const [x, y] = pointFrom(event);
    const [xs, ys] = stroke;
    if (x === xs[xs.length - 1] && y === ys[ys.length - 1]) return; // ignore tiny jitters
    xs.push(x);
    ys.push(y);
    // Draw just the new segment, so drawing feels instant
    const ctx = event.currentTarget.getContext("2d");
    if (ctx) drawStroke(ctx, [xs.slice(-2), ys.slice(-2)]);
  }

  function handlePointerUp() {
    if (!current.current) return;
    onChange([...strokes, current.current]);
    current.current = null;
  }

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height, touchAction: "none" }} // touchAction: no scrolling while drawing on tablets
      className="rounded-xl border-2 border-dashed border-slate-300 bg-white cursor-crosshair"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    />
  );
}

function drawStroke(ctx: CanvasRenderingContext2D, [xs, ys]: Stroke) {
  ctx.strokeStyle = "#1e293b";
  ctx.fillStyle = "#1e293b";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (xs.length === 1) {
    ctx.beginPath();
    ctx.arc(xs[0], ys[0], ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(xs[0], ys[0]);
  for (let i = 1; i < xs.length; i++) ctx.lineTo(xs[i], ys[i]);
  ctx.stroke();
}
