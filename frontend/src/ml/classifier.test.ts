import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ort from "onnxruntime-web/wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { SketchClassifier, softmax, topK, type ModelMeta } from "./classifier";
import { withArticle } from "./labels";
import { renderStrokes, type Stroke } from "./render";
import parity from "./parity_samples.json";

const frontendDir = join(__dirname, "..", "..");
const modelsDir = join(frontendDir, "public", "models");
const wasmFile = join(frontendDir, "node_modules", "onnxruntime-web", "dist", "ort-wasm-simd-threaded.wasm");

describe("softmax and topK", () => {
  it("softmax turns scores into probabilities that sum to 1", () => {
    const p = softmax([2, 1, 0]);
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(p[0]).toBeGreaterThan(p[1]);
    expect(p[1]).toBeGreaterThan(p[2]);
  });

  it("softmax handles very large scores without overflowing", () => {
    const p = softmax([1000, 1000]);
    expect(p[0]).toBeCloseTo(0.5, 6);
  });

  it("withArticle picks a/an", () => {
    expect(withArticle("car")).toBe("a car");
    expect(withArticle("airplane")).toBe("an airplane");
    expect(withArticle("hot air balloon")).toBe("a hot air balloon");
  });

  it("topK returns the most likely classes first", () => {
    const top = topK([0.1, 0.7, 0.2], ["a", "b", "c"], 2);
    expect(top.map((t) => t.label)).toEqual(["b", "c"]);
  });
});

// End to end: strokes -> TypeScript renderer -> ONNX Runtime Web
// must give the same probabilities Python computed for the same drawings.
describe("browser pipeline matches Python end to end", () => {
  let classifier: SketchClassifier;

  beforeAll(async () => {
    // In Node.js, hand ONNX Runtime its WebAssembly engine directly. Otherwise it
    // tries to fetch() the file, which Node can't do for local files (fails on Windows).
    ort.env.wasm.wasmBinary = readFileSync(wasmFile);
    ort.env.wasm.numThreads = 1;

    const meta = JSON.parse(readFileSync(join(modelsDir, "sketch_cnn.json"), "utf8")) as ModelMeta;
    const model = new Uint8Array(readFileSync(join(modelsDir, "sketch_cnn.onnx")));
    classifier = await SketchClassifier.create(model, meta);
  });

  it("uses the same class order as the parity samples", () => {
    expect(classifier.meta.classes).toEqual(parity.classes);
  });

  for (const [i, sample] of parity.samples.entries()) {
    it(`sample ${i}: ${sample.label} gets the same prediction and probabilities`, async () => {
      const pixels = renderStrokes(sample.strokes as Stroke[]);
      const result = await classifier.classify(pixels);
      expect(result.top[0].label).toBe(sample.predicted);
      for (let c = 0; c < sample.probs.length; c++) {
        expect(Math.abs(result.probabilities[c] - sample.probs[c])).toBeLessThan(1e-4);
      }
    });
  }
});
