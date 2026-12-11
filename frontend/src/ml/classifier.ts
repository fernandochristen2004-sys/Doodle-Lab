/**
 * Runs the sketch classifier (sketch_cnn.onnx) in the browser with ONNX Runtime Web.
 *
 * Flow: strokes -> renderStrokes() -> 28x28 pixels -> this model -> probabilities.
 * Everything runs on the player's device: no server, and the drawing never
 * leaves the browser to be classified.
 */
import * as ort from "onnxruntime-web/wasm";
import { toModelInput } from "./render";

/** The parts of sketch_cnn.json (written by ml/scripts/export_onnx.py) we use. */
export interface ModelMeta {
  classes: string[];
  input: { name: string; shape: number[] };
  output: { name: string };
}

export interface Prediction {
  label: string; // model class name, e.g. "hot air balloon"
  probability: number; // 0-1
}

export interface ClassifyResult {
  top: Prediction[]; // best guesses, most likely first
  probabilities: Float32Array; // one per class, in meta.classes order
  ms: number; // time spent running the model
}

/** Turn raw model scores (logits) into probabilities that add up to 1. */
export function softmax(logits: ArrayLike<number>): Float32Array {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) max = Math.max(max, logits[i]);
  const out = new Float32Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    out[i] = Math.exp(logits[i] - max); // subtracting max avoids overflow
    sum += out[i];
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

/** The k most likely classes, most likely first. */
export function topK(probabilities: ArrayLike<number>, classes: string[], k: number): Prediction[] {
  return classes
    .map((label, i) => ({ label, probability: probabilities[i] }))
    .sort((a, b) => b.probability - a.probability)
    .slice(0, k);
}

export class SketchClassifier {
  private constructor(
    private readonly session: ort.InferenceSession,
    readonly meta: ModelMeta,
  ) {}

  static async create(model: Uint8Array, meta: ModelMeta): Promise<SketchClassifier> {
    const session = await ort.InferenceSession.create(model, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    return new SketchClassifier(session, meta);
  }

  /** Classify one 28x28 image (Uint8Array from renderStrokes). */
  async classify(pixels: Uint8Array, k = 3): Promise<ClassifyResult> {
    const input = new ort.Tensor("float32", toModelInput(pixels), this.meta.input.shape);
    const start = performance.now();
    const outputs = await this.session.run({ [this.meta.input.name]: input });
    const ms = performance.now() - start;
    const logits = outputs[this.meta.output.name].data as Float32Array;
    const probabilities = softmax(logits);
    return { top: topK(probabilities, this.meta.classes, k), probabilities, ms };
  }
}

let loading: Promise<SketchClassifier> | null = null;

/**
 * Download the model and start ONNX Runtime (once; later calls reuse it).
 * The WebAssembly engine is served from /ort/ (copied there by scripts/copy-ort-wasm.mjs).
 */
export function loadClassifier(baseUrl = "/models"): Promise<SketchClassifier> {
  if (!loading) {
    loading = (async () => {
      ort.env.wasm.wasmPaths = "/ort/";
      ort.env.wasm.numThreads = 1; // the model is tiny; threads would need extra security headers
      const [meta, model] = await Promise.all([
        fetch(`${baseUrl}/sketch_cnn.json`).then((r) => {
          if (!r.ok) throw new Error(`Could not load model info (${r.status})`);
          return r.json() as Promise<ModelMeta>;
        }),
        fetch(`${baseUrl}/sketch_cnn.onnx`).then((r) => {
          if (!r.ok) throw new Error(`Could not load model (${r.status})`);
          return r.arrayBuffer();
        }),
      ]);
      return SketchClassifier.create(new Uint8Array(model), meta);
    })();
    loading.catch(() => {
      loading = null; // allow a retry after a failed download
    });
  }
  return loading;
}
