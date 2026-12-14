"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import GameCanvas from "@/components/GameCanvas";
import type { SketchClassifier } from "@/ml/classifier";
import { gameLabel, withArticle } from "@/ml/labels";
import { renderStrokes, type Stroke } from "@/ml/render";
import { addDrawingBody } from "@/physics/drawingBody";
import { isLineLike, type Point } from "@/physics/geometry";
import { addBoundaries } from "@/physics/scene";
import { Simulation } from "@/physics/simulation";
import { toMeters } from "@/physics/units";

const WIDTH = 800; // canvas size in pixels (= 20 x 11.25 m)
const HEIGHT = 450;

/** One object the player has drawn: enough to rebuild it exactly on Reset. */
interface PlacedDrawing {
  strokes: Stroke[];
  label: string;
  isStatic: boolean; // ramps stay fixed; everything else falls and moves
}

/** Below this, the model is guessing: the drawing becomes a "mystery object" instead. */
const MIN_CONFIDENCE = 0.5;

/** Stroke [xs, ys] -> points, for the geometry checks. */
const toPoints = ([xs, ys]: Stroke): Point[] => xs.map((x, i) => [x, ys[i]] as Point);

function buildScene(placed: PlacedDrawing[]) {
  return new Simulation((world) => {
    addBoundaries(world, toMeters(WIDTH), toMeters(HEIGHT));
    for (const d of placed) addDrawingBody(world, d.strokes, { label: d.label }, { isStatic: d.isStatic });
  });
}

export default function Play() {
  const [placed, setPlaced] = useState<PlacedDrawing[]>([]);
  const [simulation, setSimulation] = useState(() => buildScene([]));
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("Draw an object, then press Done.");
  const classifier = useRef<SketchClassifier | null>(null);

  // Load the sketch classifier in the browser (ONNX Runtime can't run on the server)
  useEffect(() => {
    import("@/ml/classifier")
      .then(({ loadClassifier }) => loadClassifier())
      .then((c) => (classifier.current = c))
      .catch(() => setMessage("The AI couldn't load: drawings will still work, without names."));
  }, []);

  async function finishDrawing() {
    if (strokes.length === 0) return;
    let label = "unknown";
    if (classifier.current) {
      const best = (await classifier.current.classify(renderStrokes(strokes))).top[0];
      // Drawings that aren't one of the 12 objects (a square, a house) still get a best guess;
      // only trust it when the model is reasonably sure
      if (best.probability >= MIN_CONFIDENCE) label = best.label;
    }
    // A ramp must be called "line" AND look like one: one long, fairly straight stroke.
    // (The model scales every drawing up, so it can't tell a tiny scribble from a long line.)
    const isRamp = label === "line" && isLineLike(strokes.map(toPoints));
    if (label === "line" && !isRamp) label = "unknown";
    const drawing: PlacedDrawing = { strokes, label, isStatic: isRamp };
    const body = addDrawingBody(simulation.world, strokes, { label }, { isStatic: drawing.isStatic });
    setStrokes([]);
    if (!body) {
      setMessage("That was too tiny to become an object. Try drawing it bigger!");
      return;
    }
    setPlaced([...placed, drawing]);
    const next = drawing.isStatic ? "It stays where you drew it." : "Press Play to drop it.";
    if (label === "unknown") {
      setMessage(`❓ I'm not sure what that is, but it's ready to go! ${next}`);
    } else {
      const { emoji, name } = gameLabel(label);
      const sentence = withArticle(name);
      setMessage(`${emoji} ${sentence[0].toUpperCase()}${sentence.slice(1)}! ${next}`);
    }
  }

  function reset() {
    // Rebuild from the saved drawings: everything goes back to where it was drawn
    setSimulation(buildScene(placed));
    setRunning(false);
  }

  function clearAll() {
    setPlaced([]);
    setStrokes([]);
    setSimulation(buildScene([]));
    setRunning(false);
    setMessage("Draw an object, then press Done.");
  }

  const button = "rounded-lg px-4 py-2 font-medium disabled:opacity-40";
  const secondary = `${button} bg-slate-200 hover:bg-slate-300`;
  const primary = `${button} bg-emerald-600 text-white hover:bg-emerald-700`;

  return (
    <main className="min-h-screen bg-amber-50 p-8 text-slate-800">
      <div className="mb-1 flex items-baseline gap-4">
        <h1 className="text-3xl font-bold">Doodle Lab</h1>
        <Link href="/" className="text-slate-600 underline">
          model tester
        </Link>
      </div>
      <p className="mb-4 text-lg">{message}</p>

      <div className="mb-4 flex flex-wrap gap-2">
        <button className={primary} onClick={finishDrawing} disabled={running || strokes.length === 0}>
          Done
        </button>
        <button className={secondary} onClick={() => setStrokes(strokes.slice(0, -1))}
          disabled={running || strokes.length === 0}>
          Undo stroke
        </button>
        <span className="mx-2 border-l border-slate-300" />
        <button className={primary} onClick={() => setRunning(!running)} disabled={strokes.length > 0}>
          {running ? "Pause" : "Play"}
        </button>
        <button className={secondary} onClick={reset}>
          Reset
        </button>
        <button className={secondary} onClick={clearAll}>
          Clear all
        </button>
      </div>

      <GameCanvas
        simulation={simulation}
        running={running}
        width={WIDTH}
        height={HEIGHT}
        strokes={strokes}
        onStrokesChange={setStrokes}
        drawingEnabled={!running}
      />
      <p className="mt-2 text-sm text-slate-500">
        Tip: a drawn line becomes a fixed ramp. Draw one, then draw a ball above it and press Play.
      </p>
    </main>
  );
}
