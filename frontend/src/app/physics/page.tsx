"use client";

import Link from "next/link";
import { useState } from "react";
import type { World } from "planck";
import PhysicsView from "@/components/PhysicsView";
import { addBall, addBoundaries, addBox, addRamp } from "@/physics/scene";
import { Simulation } from "@/physics/simulation";
import { toMeters } from "@/physics/units";

const WIDTH = 800; // canvas size in pixels (= 20 x 11.25 m)
const HEIGHT = 450;

/** The starting scene: a room with a ramp, a ball at the top and a stack of boxes. */
function buildPlayground(world: World) {
  const w = toMeters(WIDTH);
  const h = toMeters(HEIGHT);
  addBoundaries(world, w, h);
  addRamp(world, 1, 4, 9, 8.5);
  addBall(world, 2, 2.5, 0.5);
  for (let i = 0; i < 5; i++) addBox(world, 15, h - 0.5 - i * 1.02, 1, 1);
}

export default function PhysicsPlayground() {
  const [simulation, setSimulation] = useState(() => new Simulation(buildPlayground));
  const [running, setRunning] = useState(false);

  function reset() {
    setSimulation(new Simulation(buildPlayground));
    setRunning(false);
  }

  function dropBall(xPx: number, yPx: number) {
    addBall(simulation.world, toMeters(xPx), toMeters(yPx), 0.3 + Math.random() * 0.4);
  }

  function dropBox() {
    addBox(simulation.world, 5 + Math.random() * 10, 1, 0.8, 0.8, Math.random());
  }

  const button = "rounded-lg px-4 py-2 font-medium disabled:opacity-40";
  const secondary = `${button} bg-slate-200 hover:bg-slate-300`;
  const primary = `${button} bg-emerald-600 text-white hover:bg-emerald-700`;

  return (
    <main className="min-h-screen bg-amber-50 p-8 text-slate-800">
      <div className="mb-1 flex items-baseline gap-4">
        <h1 className="text-3xl font-bold">Physics playground</h1>
        <Link href="/" className="text-slate-600 underline">
          ← back to drawing
        </Link>
      </div>
      <p className="mb-6 text-slate-600">Click the canvas to drop a ball. Press Play to start the world.</p>

      <div className="mb-4 flex flex-wrap gap-2">
        <button className={primary} onClick={() => setRunning(!running)}>
          {running ? "Pause" : "Play"}
        </button>
        <button className={secondary} onClick={() => simulation.step()} disabled={running}>
          Step
        </button>
        <button className={secondary} onClick={dropBox}>
          Drop a box
        </button>
        <button className={secondary} onClick={reset}>
          Reset
        </button>
      </div>

      <PhysicsView simulation={simulation} running={running} width={WIDTH} height={HEIGHT} onClick={dropBall} />
    </main>
  );
}
