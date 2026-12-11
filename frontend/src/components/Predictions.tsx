"use client";

import type { Prediction } from "@/ml/classifier";
import { gameLabel } from "@/ml/labels";

interface PredictionsProps {
  predictions: Prediction[]; // top guesses, most likely first
  hasDrawing: boolean;
}

/** Below this, the model isn't sure, so we ask instead of guessing. */
export const CONFIDENT = 0.7;

/** Shows the model's guess in kid-friendly words, plus its top guesses as bars. */
export default function Predictions({ predictions, hasDrawing }: PredictionsProps) {
  if (!hasDrawing || predictions.length === 0) {
    return <p className="text-lg text-slate-500">Draw something and I&apos;ll guess what it is!</p>;
  }

  const [best, second] = predictions;
  const bestLabel = gameLabel(best.label);
  const message =
    best.probability >= CONFIDENT
      ? `I think it's a ${bestLabel.name}! ${bestLabel.emoji}`
      : `Hmm… is it a ${bestLabel.name} or a ${gameLabel(second.label).name}?`;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xl font-semibold">{message}</p>
      <ul className="flex flex-col gap-2">
        {predictions.map((p) => {
          const label = gameLabel(p.label);
          const percent = Math.round(p.probability * 100);
          return (
            <li key={p.label} className="flex items-center gap-3">
              <span className="w-40 truncate">
                {label.emoji} {label.name}
              </span>
              <span className="h-3 w-40 overflow-hidden rounded-full bg-slate-200">
                <span
                  className="block h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${percent}%` }}
                />
              </span>
              <span className="w-12 text-right tabular-nums">{percent}%</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
