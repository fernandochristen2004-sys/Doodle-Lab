/**
 * Turn strokes into the small grayscale image the sketch model expects.
 *
 * This is an exact port of ml/src/render.py, so a drawing made in the browser
 * is preprocessed exactly like the training data. Same steps:
 *
 *   1. find the bounding box of all points
 *   2. scale the longest side to fill the image (minus padding), keeping aspect ratio
 *   3. center it
 *   4. rasterize at 8x resolution: a high-res pixel is ink if its center is
 *      within LINE_WIDTH/2 of any stroke segment (round caps and joins)
 *   5. shrink: each final pixel = share of inked high-res pixels in its 8x8
 *      block, scaled to 0-255 with integer rounding
 *
 * Output: Uint8Array of length size*size (row by row), background 0, ink 255.
 *
 * The arithmetic below mirrors the Python version operation for operation, so
 * both produce identical pixels (checked by render.test.ts against
 * parity_samples.json). If you change a constant or a step, change both.
 */

/** One stroke: [xs, ys], optionally followed by timestamps (ignored). */
export type Stroke = [number[], number[], ...number[][]];

export const IMAGE_SIZE = 28; // final image is IMAGE_SIZE x IMAGE_SIZE pixels
export const SCALE = 8; // rasterize at 8x resolution, then average 8x8 blocks
export const PADDING = 2; // empty border, in final-image pixels
export const LINE_WIDTH = 1.75; // stroke thickness, in final-image pixels

export interface RenderOptions {
  size?: number;
  padding?: number;
  lineWidth?: number;
}

export function renderStrokes(strokes: Stroke[], options: RenderOptions = {}): Uint8Array {
  const size = options.size ?? IMAGE_SIZE;
  const padding = options.padding ?? PADDING;
  const lineWidth = options.lineWidth ?? LINE_WIDTH;

  // 1. Bounding box of all points
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let anyPoint = false;
  for (const [xs, ys] of strokes) {
    const n = Math.min(xs.length, ys.length);
    for (let i = 0; i < n; i++) {
      anyPoint = true;
      if (xs[i] < minX) minX = xs[i];
      if (xs[i] > maxX) maxX = xs[i];
      if (ys[i] < minY) minY = ys[i];
      if (ys[i] > maxY) maxY = ys[i];
    }
  }
  if (!anyPoint) return new Uint8Array(size * size);

  const width = maxX - minX;
  const height = maxY - minY;
  const longest = Math.max(width, height);

  // 2 + 3. Scale and center
  const hiRes = size * SCALE;
  const box = (size - 2 * padding) * SCALE;
  const scale = longest > 0 ? box / longest : 1.0;
  const offX = (hiRes - width * scale) / 2 - minX * scale;
  const offY = (hiRes - height * scale) / 2 - minY * scale;
  const radius = (lineWidth * SCALE) / 2;
  const r2 = radius * radius;

  // 4. Rasterize at high resolution
  const ink = new Uint8Array(hiRes * hiRes);
  for (const [xs, ys] of strokes) {
    const n = Math.min(xs.length, ys.length);
    if (n === 0) continue;
    const px: number[] = new Array(n);
    const py: number[] = new Array(n);
    for (let i = 0; i < n; i++) {
      px[i] = xs[i] * scale + offX;
      py[i] = ys[i] * scale + offY;
    }
    const segments = n > 1 ? n - 1 : 1;
    for (let s = 0; s < segments; s++) {
      const ax = px[s], ay = py[s];
      const bx = n > 1 ? px[s + 1] : ax;
      const by = n > 1 ? py[s + 1] : ay;

      // only test pixels near this segment
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - radius));
      const x1 = Math.min(hiRes - 1, Math.ceil(Math.max(ax, bx) + radius));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - radius));
      const y1 = Math.min(hiRes - 1, Math.ceil(Math.max(ay, by) + radius));
      if (x0 > x1 || y0 > y1) continue;

      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      for (let y = y0; y <= y1; y++) {
        const cy = y + 0.5;
        for (let x = x0; x <= x1; x++) {
          const cx = x + 0.5;
          let t = 0.0; // a single dot
          if (len2 > 0) {
            t = ((cx - ax) * dx + (cy - ay) * dy) / len2;
            t = Math.min(Math.max(t, 0.0), 1.0); // closest point on the segment
          }
          const ex = cx - ax - t * dx;
          const ey = cy - ay - t * dy;
          if (ex * ex + ey * ey <= r2) ink[y * hiRes + x] = 1;
        }
      }
    }
  }

  // 5. Average 8x8 blocks down to the final size
  const out = new Uint8Array(size * size);
  const block = SCALE * SCALE;
  for (let by = 0; by < size; by++) {
    for (let bx = 0; bx < size; bx++) {
      let count = 0;
      for (let y = by * SCALE; y < (by + 1) * SCALE; y++) {
        const row = y * hiRes;
        for (let x = bx * SCALE; x < (bx + 1) * SCALE; x++) count += ink[row + x];
      }
      out[by * size + bx] = Math.floor((count * 255 + Math.floor(block / 2)) / block);
    }
  }
  return out;
}

/** The model's input: Float32 pixel values 0-255, shape [1, 1, size, size]. */
export function toModelInput(pixels: Uint8Array): Float32Array {
  return Float32Array.from(pixels);
}
