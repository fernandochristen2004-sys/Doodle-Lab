"""Turn Quick, Draw!-style strokes into small grayscale images.

A drawing is a list of strokes, each stroke being [xs, ys] (extra entries such
as timestamps are ignored). Every drawing is normalized the same way, no matter
where or how big it was drawn:

    1. find the bounding box of all points
    2. scale it so the longest side fills the image (minus padding), keeping aspect ratio
    3. center it
    4. rasterize the strokes at 8x resolution: a high-res pixel is ink if its center
       is within LINE_WIDTH/2 of any stroke segment (this gives round caps and joins)
    5. shrink to the final size: each final pixel = share of inked high-res pixels
       in its 8x8 block, scaled to 0-255 with integer rounding

Output: uint8 array of shape (size, size), background 0 and ink 255.

Why not use a drawing library (PIL, HTML canvas)? Their line drawing and
anti-aliasing differ between libraries and browsers, so the browser could never
reproduce the training images exactly. This algorithm is plain arithmetic, so
the TypeScript port (frontend/src/ml/render.ts) produces identical pixels.
If you change a constant or a step here, change it there too.
"""

from __future__ import annotations

import math

import numpy as np

IMAGE_SIZE = 28    # final image is IMAGE_SIZE x IMAGE_SIZE pixels
SCALE = 8          # rasterize at 8x resolution, then average 8x8 blocks
PADDING = 2        # empty border, in final-image pixels
LINE_WIDTH = 1.75  # stroke thickness, in final-image pixels


def render_strokes(
    strokes: list,
    size: int = IMAGE_SIZE,
    padding: float = PADDING,
    line_width: float = LINE_WIDTH,
) -> np.ndarray:
    """Render one drawing (list of [xs, ys] strokes) to a (size, size) uint8 image."""
    points = [(x, y) for stroke in strokes for x, y in zip(stroke[0], stroke[1])]
    if not points:
        return np.zeros((size, size), dtype=np.uint8)

    min_x = float(min(p[0] for p in points))
    min_y = float(min(p[1] for p in points))
    width = float(max(p[0] for p in points)) - min_x
    height = float(max(p[1] for p in points)) - min_y
    longest = max(width, height)

    hi_res = size * SCALE
    box = (size - 2 * padding) * SCALE       # space available for the drawing
    scale = box / longest if longest > 0 else 1.0
    off_x = (hi_res - width * scale) / 2 - min_x * scale   # centers the drawing
    off_y = (hi_res - height * scale) / 2 - min_y * scale
    radius = line_width * SCALE / 2
    r2 = radius * radius

    ink = np.zeros((hi_res, hi_res), dtype=bool)
    centers = np.arange(hi_res, dtype=np.float64) + 0.5   # pixel centers

    for stroke in strokes:
        xy = [(x * scale + off_x, y * scale + off_y) for x, y in zip(stroke[0], stroke[1])]
        if not xy:
            continue
        segments = list(zip(xy[:-1], xy[1:])) if len(xy) > 1 else [(xy[0], xy[0])]
        for (ax, ay), (bx, by) in segments:
            # only test pixels near this segment
            x0 = max(0, math.floor(min(ax, bx) - radius))
            x1 = min(hi_res - 1, math.ceil(max(ax, bx) + radius))
            y0 = max(0, math.floor(min(ay, by) - radius))
            y1 = min(hi_res - 1, math.ceil(max(ay, by) + radius))
            if x0 > x1 or y0 > y1:
                continue
            px = centers[x0:x1 + 1][None, :]
            py = centers[y0:y1 + 1][:, None]
            dx, dy = bx - ax, by - ay
            len2 = dx * dx + dy * dy
            if len2 > 0:
                t = ((px - ax) * dx + (py - ay) * dy) / len2
                t = np.minimum(np.maximum(t, 0.0), 1.0)   # closest point on the segment
            else:
                t = 0.0                                   # a single dot
            ex = px - ax - t * dx
            ey = py - ay - t * dy
            ink[y0:y1 + 1, x0:x1 + 1] |= (ex * ex + ey * ey) <= r2

    counts = ink.reshape(size, SCALE, size, SCALE).sum(axis=(1, 3), dtype=np.int64)
    block = SCALE * SCALE
    return ((counts * 255 + block // 2) // block).astype(np.uint8)
