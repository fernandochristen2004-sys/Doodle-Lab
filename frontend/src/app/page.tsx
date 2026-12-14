"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import DrawingCanvas from "@/components/DrawingCanvas";
import PixelPreview from "@/components/PixelPreview";
import Predictions from "@/components/Predictions";
import TestKit from "@/components/TestKit";
import type { Prediction, SketchClassifier } from "@/ml/classifier";
import { IMAGE_SIZE, renderStrokes, type Stroke } from "@/ml/render";

interface DrawingState {
  strokes: Stroke[];
  pixels: Uint8Array; // the 28x28 image the model will see
  renderMs: number; // how long turning strokes into pixels took
}

const EMPTY: DrawingState = { strokes: [], pixels: renderStrokes([]), renderMs: 0 };

type ModelStatus = "loading" | "ready" | "error";

export default function Home() {
  const [drawing, setDrawing] = useState<DrawingState>(EMPTY);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [inferMs, setInferMs] = useState<number | null>(null);
  const [status, setStatus] = useState<ModelStatus>("loading");
  const [benchmark, setBenchmark] = useState<string | null>(null);

  const classifier = useRef<SketchClassifier | null>(null);
  const latestRequest = useRef(0); // ignore answers to older drawings

  // Download the model once, when the page opens. The classifier module is
  // imported here (in the browser only) because ONNX Runtime can't run on the server.
  useEffect(() => {
    import("@/ml/classifier")
      .then(({ loadClassifier }) => loadClassifier())
      .then((c) => {
        classifier.current = c;
        setStatus("ready");
      })
      .catch((error) => {
        console.error(error);
        setStatus("error");
      });
  }, []);

  const { strokes, pixels, renderMs } = drawing;

  // Re-render the model input and re-classify whenever the strokes change
  function updateStrokes(next: Stroke[]) {
    const start = performance.now();
    const nextPixels = renderStrokes(next);
    setDrawing({ strokes: next, pixels: nextPixels, renderMs: performance.now() - start });
    setBenchmark(null);

    const model = classifier.current;
    if (!model || next.length === 0) {
      setPredictions([]);
      setInferMs(null);
      return;
    }
    const request = ++latestRequest.current;
    model.classify(nextPixels).then((result) => {
      if (request !== latestRequest.current) return; // a newer drawing is already being classified
      setPredictions(result.top);
      setInferMs(result.ms);
    });
  }

  // Time the model on the current drawing: median of 200 runs after 20 warm-ups
  async function runBenchmark() {
    const model = classifier.current;
    if (!model) return;
    setBenchmark("measuring…");
    for (let i = 0; i < 20; i++) await model.classify(pixels);
    const times: number[] = [];
    for (let i = 0; i < 200; i++) times.push((await model.classify(pixels)).ms);
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)];
    const p95 = times[Math.floor(times.length * 0.95)];
    setBenchmark(`median ${median.toFixed(2)} ms · 95th percentile ${p95.toFixed(2)} ms (200 runs)`);
  }

  const points = strokes.reduce((sum, [xs]) => sum + xs.length, 0);

  return (
    <main className="min-h-screen bg-amber-50 p-8 text-slate-800">
      <h1 className="text-3xl font-bold">Doodle Lab</h1>
      <p className="mb-6 text-slate-600">
        Draw something: a car, a balloon, a cannon…{" "}
        <Link href="/play" className="underline">
          Play: draw objects into a physics world →
        </Link>
      </p>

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
          {status === "ready" && (
            <TestKit strokes={strokes} predictions={predictions} onSaved={() => updateStrokes([])} />
          )}
        </div>

        <div className="flex min-w-80 flex-col gap-6">
          <section>
            {status === "loading" && <p className="text-slate-500">Waking up the AI…</p>}
            {status === "error" && (
              <p className="text-red-600">The AI couldn&apos;t load. Try refreshing the page.</p>
            )}
            {status === "ready" && <Predictions predictions={predictions} hasDrawing={strokes.length > 0} />}
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="font-semibold">What the model sees ({IMAGE_SIZE}×{IMAGE_SIZE})</h2>
            <PixelPreview pixels={pixels} size={IMAGE_SIZE} />
            <p className="text-sm text-slate-500">
              {strokes.length} strokes · {points} points · rendered in {renderMs.toFixed(2)} ms
              {inferMs !== null && ` · model ${inferMs.toFixed(2)} ms`}
            </p>
            {status === "ready" && strokes.length > 0 && (
              <div className="flex items-center gap-3 text-sm">
                <button className="text-slate-600 underline hover:text-slate-900" onClick={runBenchmark}>
                  Measure speed
                </button>
                {benchmark && <span className="text-slate-500">{benchmark}</span>}
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
