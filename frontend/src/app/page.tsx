"use client";

import { useState } from "react";
import DrawingCanvas from "@/components/DrawingCanvas";
import PixelPreview from "@/components/PixelPreview";
import { IMAGE_SIZE, renderStrokes, type Stroke } from "@/ml/render";

interface DrawingState {
  strokes: Stroke[];
  pixels: Uint8Array; // the 28x28 image the model will see
  renderMs: number; // how long turning strokes into pixels took
}

const EMPTY: DrawingState = { strokes: [], pixels: renderStrokes([]), renderMs: 0 };

export default function Home() {
  const [drawing, setDrawing] = useState<DrawingState>(EMPTY);
  const { strokes, pixels, renderMs } = drawing;

  // Re-render the model input whenever the strokes change (new stroke, undo, clear)
  function updateStrokes(next: Stroke[]) {
    const start = performance.now();
    const nextPixels = renderStrokes(next);
    setDrawing({ strokes: next, pixels: nextPixels, renderMs: performance.now() - start });
  }

  const points = strokes.reduce((sum, [xs]) => sum + xs.length, 0);

  return (
    <main className="min-h-screen bg-amber-50 p-8 text-slate-800">
      <h1 className="text-3xl font-bold">Doodle Lab</h1>
      <p className="mb-6 text-slate-600">Draw something: a car, a balloon, a cannon…</p>

      <div className="flex flex-wrap items-start gap-8">
        <div className="flex flex-col gap-3">
          <DrawingCanvas strokes={strokes} onChange={updateStrokes} />
          <div className="flex gap-2">
            <button
              className="rounded-lg bg-slate-200 px-4 py-2 font-medium hover:bg-slate-300 disabled:opacity-40"
              onClick={() => updateStrokes(strokes.slice(0, -1))}
              disabled={strokes.length === 0}
            >
              Undo
            </button>
            <button
              className="rounded-lg bg-slate-200 px-4 py-2 font-medium hover:bg-slate-300 disabled:opacity-40"
              onClick={() => updateStrokes([])}
              disabled={strokes.length === 0}
            >
              Clear
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <h2 className="font-semibold">What the model sees ({IMAGE_SIZE}×{IMAGE_SIZE})</h2>
          <PixelPreview pixels={pixels} size={IMAGE_SIZE} />
          <p className="text-sm text-slate-500">
            {strokes.length} strokes · {points} points · rendered in {renderMs.toFixed(2)} ms
          </p>
        </div>
      </div>
    </main>
  );
}
