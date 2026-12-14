/**
 * Physics engines work in metres, kilograms and seconds, and are tuned for
 * objects roughly 0.1 to 10 m in size. The canvas works in pixels, so we convert:
 * 40 px on screen = 1 m in the simulation. An 800 x 450 px canvas is a 20 x 11.25 m world.
 *
 * Coordinates are "y down" like the canvas (gravity points to +y), so positions
 * convert by scaling only, with no flipping.
 */
export const PIXELS_PER_METER = 40;

export const toMeters = (px: number) => px / PIXELS_PER_METER;
export const toPixels = (m: number) => m * PIXELS_PER_METER;
