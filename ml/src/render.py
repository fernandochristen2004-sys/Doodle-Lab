"""Turn Quick, Draw!-style strokes into small grayscale images.

A drawing's a list of strokes, each stroke being [xs, ys] (extra entries such
as timestamps are ignored). Every drawing is normalized the same way, no matter
where or how big it was drawn:

    1. find the bounding box of all points
    2. scale it so the longest side fills the image (minus padding), keeping aspect ratio
    3. center it
    4. draw the strokes at 8x resolution with round caps and joins
    5. shrink to the final size by averaging 8x8 pixel blocks (smooth, anti-aliased lines)

Output: uint8 array of shape (size, size), background 0 and ink 255.

IMPORTANT: the browser uses a TypeScript port of this exact procedure, so the
model sees player drawings the same way it saw training drawings. If you change
a constant or a step here, change it there too.
"""

from __future__ import annotations

import numpy as np
from PIL import Image, ImageDraw

IMAGE_SIZE = 28    # final image is IMAGE_SIZE x IMAGE_SIZE pixels
SCALE = 8          # draw at 8x resolution, then average 8x8 blocks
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

    pts = np.asarray(points, dtype=np.float64)
    mins = pts.min(axis=0)
    extent = pts.max(axis=0) - mins          # (width, height) of the drawing
    longest = extent.max()

    hi_res = size * SCALE
    box = (size - 2 * padding) * SCALE       # space available for the drawing
    scale = box / longest if longest > 0 else 1.0
    offset = (hi_res - extent * scale) / 2 - mins * scale  # centers the drawing

    width_px = line_width * SCALE
    radius = width_px / 2

    canvas = Image.new("L", (hi_res, hi_res), 0)
    draw = ImageDraw.Draw(canvas)
    for stroke in strokes:
        xy = [(x * scale + offset[0], y * scale + offset[1])
              for x, y in zip(stroke[0], stroke[1])]
        if not xy:
            continue
        if len(xy) > 1:
            draw.line(xy, fill=255, width=round(width_px), joint="curve")
        for x, y in (xy[0], xy[-1]):  # round caps at both ends (also draws single dots)
            draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=255)

    return np.asarray(canvas.reduce(SCALE), dtype=np.uint8)