"use client";

import { useEffect, useRef } from "react";

interface PixelPreviewProps {
  pixels: Uint8Array; // size*size values, 0 = background, 255 = ink
  size: number;
  zoom?: number;
}

/** Shows the small image the model receives, enlarged so you can see each pixel. */
export default function PixelPreview({ pixels, size, zoom = 6 }: PixelPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const image = ctx.createImageData(size, size);
    for (let i = 0; i < pixels.length; i++) {
      const v = 255 - pixels[i]; // show dark ink on white, like the sample grid
      image.data[i * 4] = v;
      image.data[i * 4 + 1] = v;
      image.data[i * 4 + 2] = v;
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }, [pixels, size]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      style={{ width: size * zoom, height: size * zoom, imageRendering: "pixelated" }}
      className="rounded-md border border-slate-300"
    />
  );
}
