"use client";

import { useState } from "react";
import type { Prediction } from "@/ml/classifier";
import { GAME_LABELS, gameLabel } from "@/ml/labels";
import type { Stroke } from "@/ml/render";

/** One labeled drawing, in the format ml/scripts/eval_drawings.py reads. */
export interface LabeledDrawing {
  label: string; // what the person meant to draw (model class name)
  strokes: Stroke[];
  predicted: string | null; // what the browser model said
  confidence: number | null;
}

interface TestKitProps {
  strokes: Stroke[];
  predictions: Prediction[];
  onSaved: () => void; // clear the canvas for the next drawing
}

const STORAGE_KEY = "doodle-lab-test-drawings";
const CLASSES = Object.keys(GAME_LABELS);

/**
 * Developer tool: label your own drawings and download them as JSON, to measure
 * how the model does on real drawings (not just Quick, Draw! test data).
 * Saved drawings are also copied to this browser's storage, so a refresh doesn't lose them.
 */
export default function TestKit({ strokes, predictions, onSaved }: TestKitProps) {
  const [label, setLabel] = useState(CLASSES[0]);
  const [saved, setSaved] = useState<LabeledDrawing[]>([]);

  function persist(drawings: LabeledDrawing[]) {
    setSaved(drawings);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(drawings));
    } catch {
      // storage full or blocked: the drawings still live in memory until downloaded
    }
  }

  function save() {
    const best = predictions[0];
    persist([
      ...saved,
      { label, strokes, predicted: best?.label ?? null, confidence: best?.probability ?? null },
    ]);
    onSaved();
  }

  function restore() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as LabeledDrawing[];
      setSaved(stored);
    } catch {
      setSaved([]);
    }
  }

  function download() {
    const file = new Blob([JSON.stringify({ version: 1, drawings: saved })], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = "my_drawings.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  function clearAll() {
    if (window.confirm(`Delete all ${saved.length} saved drawings?`)) persist([]);
  }

  const correct = saved.filter((d) => d.predicted === d.label).length;
  const perClass = CLASSES.map((c) => saved.filter((d) => d.label === c).length);

  return (
    <details className="max-w-[480px] rounded-xl border border-slate-300 bg-white p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Test kit: label and save your drawings</summary>
      <div className="mt-3 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span>I drew a</span>
          <select
            className="rounded-md border border-slate-300 px-2 py-1"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          >
            {CLASSES.map((c) => (
              <option key={c} value={c}>
                {gameLabel(c).emoji} {gameLabel(c).name} ({c})
              </option>
            ))}
          </select>
          <button
            className="rounded-lg bg-emerald-600 px-3 py-1 font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
            onClick={save}
            disabled={strokes.length === 0}
          >
            Save drawing
          </button>
        </div>

        <p className="text-slate-600">
          {saved.length} saved
          {saved.length > 0 && ` · browser model correct on ${correct}/${saved.length}`}
        </p>
        <p className="text-slate-500">
          Per object:{" "}
          {CLASSES.map((c, i) => `${gameLabel(c).emoji}${perClass[i]}`).join("  ")}
        </p>

        <div className="flex flex-wrap gap-2">
          <button className="rounded-lg bg-slate-200 px-3 py-1 hover:bg-slate-300 disabled:opacity-40"
            onClick={download} disabled={saved.length === 0}>
            Download my_drawings.json
          </button>
          <button className="rounded-lg bg-slate-200 px-3 py-1 hover:bg-slate-300" onClick={restore}>
            Restore from this browser
          </button>
          <button className="rounded-lg bg-slate-200 px-3 py-1 hover:bg-slate-300 disabled:opacity-40"
            onClick={clearAll} disabled={saved.length === 0}>
            Delete all
          </button>
        </div>
      </div>
    </details>
  );
}
