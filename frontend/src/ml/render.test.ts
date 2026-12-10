import { describe, expect, it } from "vitest";
import { IMAGE_SIZE, renderStrokes, type Stroke } from "./render";
import parity from "./parity_samples.json";

// parity_samples.json is written by ml/scripts/export_onnx.py: real Quick, Draw!
// drawings with the exact pixels the Python renderer produced for training.
describe("renderStrokes matches the Python training renderer", () => {
  it("uses the same image size as the exported model", () => {
    expect(parity.image_size).toBe(IMAGE_SIZE);
  });

  for (const [i, sample] of parity.samples.entries()) {
    it(`sample ${i}: ${sample.label} has identical pixels`, () => {
      const pixels = renderStrokes(sample.strokes as Stroke[]);
      expect(pixels.length).toBe(sample.pixels.length);
      const mismatches = sample.pixels.filter((value, j) => value !== pixels[j]).length;
      expect(mismatches).toBe(0);
    });
  }
});

describe("renderStrokes edge cases", () => {
  it("returns a blank image for an empty drawing", () => {
    const pixels = renderStrokes([]);
    expect(pixels.length).toBe(IMAGE_SIZE * IMAGE_SIZE);
    expect(pixels.every((v) => v === 0)).toBe(true);
  });

  it("draws a single dot in the middle", () => {
    const pixels = renderStrokes([[[5], [5]]]);
    const center = (IMAGE_SIZE / 2) * IMAGE_SIZE + IMAGE_SIZE / 2;
    expect(pixels[center]).toBeGreaterThan(0);
  });

  it("gives the same image no matter where or how big the drawing is", () => {
    const small: Stroke[] = [[[0, 10, 10, 0, 0], [0, 0, 5, 5, 0]]];
    const bigAndMoved: Stroke[] = [[[500, 600, 600, 500, 500], [300, 300, 350, 350, 300]]];
    expect(renderStrokes(bigAndMoved)).toEqual(renderStrokes(small));
  });
});
