"use client";

import { useEffect, useRef } from "react";
import { drawWorld } from "@/physics/draw";
import { FixedStepper, type Simulation } from "@/physics/simulation";

interface PhysicsViewProps {
  simulation: Simulation;
  running: boolean;
  width: number; // canvas size in pixels
  height: number;
  onClick?: (xPx: number, yPx: number) => void;
}

/**
 * Shows a simulation on a canvas and, while `running`, advances it in fixed steps
 * on every animation frame. Drawing happens every frame, even when paused.
 */
export default function PhysicsView({ simulation, running, width, height, onClick }: PhysicsViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    // Sharp drawing on high-DPI screens
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const stepper = new FixedStepper(() => simulation.step());
    let last = performance.now();
    let frame = 0;

    const loop = (now: number) => {
      const elapsed = (now - last) / 1000;
      last = now;
      if (running) stepper.advance(elapsed);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawWorld(ctx, simulation.world, width, height);
      if (statusRef.current) {
        // Updated directly (not via React state) so the page doesn't re-render 60 times a second
        statusRef.current.textContent =
          `t = ${simulation.time.toFixed(2)} s · step ${simulation.stepCount}`;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [simulation, running, width, height]);

  function handleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    if (!onClick) return;
    const rect = event.currentTarget.getBoundingClientRect();
    onClick(((event.clientX - rect.left) / rect.width) * width, ((event.clientY - rect.top) / rect.height) * height);
  }

  return (
    <div className="flex flex-col gap-1">
      <canvas
        ref={canvasRef}
        style={{ width, height }}
        className="rounded-xl border-2 border-slate-300 bg-white"
        onClick={handleClick}
      />
      <span ref={statusRef} className="text-sm tabular-nums text-slate-500" />
    </div>
  );
}
