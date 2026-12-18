"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import GameCanvas from "@/components/GameCanvas";
import type { SketchClassifier } from "@/ml/classifier";
import { gameLabel, withArticle } from "@/ml/labels";
import { renderStrokes, type Stroke } from "@/ml/render";
import { addDrawingBody, MIN_DRAWING_SIZE_PX } from "@/physics/drawingBody";
import { boundingBox, isLineLike, type Point } from "@/physics/geometry";
import { splitDrawing } from "@/physics/split";
import { detectWheels, looksLikeBoard, type Wheel } from "@/physics/parts";
import { addCannon, cannonAt, fireCannon } from "@/physics/cannon";
import { addAirplane, addHelicopter, stopAllRotors } from "@/physics/flying";
import { addBalloon, addDrawnBall, addParachute } from "@/physics/objects";
import { addBoundaries } from "@/physics/scene";
import { Simulation } from "@/physics/simulation";
import { addSpring } from "@/physics/spring";
import { sketchBody, sketchHelicopter, sketchVehicle } from "@/render/sketch";
import { addVehicle, stopAllEngines, VEHICLE_SPECS } from "@/physics/vehicle";
import { toMeters } from "@/physics/units";

const WIDTH = 800; // canvas size in pixels (= 20 x 11.25 m)
const HEIGHT = 450;

/** One object the player has drawn: enough to rebuild it exactly on Reset. */
interface PlacedDrawing {
  strokes: Stroke[];
  label: string;
  isStatic: boolean; // ramps stay fixed; everything else falls and moves
  wheels: Wheel[]; // detected wheels (canvas pixels); empty for non-wheeled objects
}

const START_MESSAGE = "Draw something (a car, a ramp, a ball…), then press Done.";

/** Objects that drive on wheels. */
const WHEELED = new Set(["car", "truck", "bicycle", "skateboard"]);

/** Below this, the model is guessing: the drawing becomes a "mystery object" instead. */
const MIN_CONFIDENCE = 0.5;

/** Stroke [xs, ys] -> points, for the geometry checks. */
const toPoints = ([xs, ys]: Stroke): Point[] => xs.map((x, i) => [x, ys[i]] as Point);

/**
 * Create the physics for a placed drawing, and attach the player's strokes to it so
 * the drawing itself is shown moving (the hand-drawn look).
 */
function addPlaced(simulation: Simulation, d: PlacedDrawing) {
  const spec = VEHICLE_SPECS[d.label];
  if (spec && d.wheels.length > 0 && !d.isStatic) {
    const vehicle = addVehicle(simulation.world, d.strokes, d.wheels, { label: d.label }, spec, simulation);
    if (vehicle) {
      sketchVehicle(vehicle, d.strokes, d.wheels);
      return vehicle.chassis;
    }
  }
  const body = addBody(simulation, d);
  if (body && d.label === "helicopter" && !d.isStatic) sketchHelicopter(body, d.strokes);
  else if (body) sketchBody(body, d.strokes);
  return body;
}

/**
 * The physics for a placed drawing that isn't a vehicle with wheels: a fixed ramp;
 * a ball, balloon, parachute, spring, cannon, helicopter or airplane with its own
 * behavior; otherwise a single body that falls and tumbles.
 */
function addBody(simulation: Simulation, d: PlacedDrawing) {
  const info = { label: d.label };
  if (d.isStatic) return addDrawingBody(simulation.world, d.strokes, info, { isStatic: true });
  if (d.label === "circle") return addDrawnBall(simulation, d.strokes, info);
  if (d.label === "hot air balloon") return addBalloon(simulation, d.strokes, info);
  if (d.label === "parachute") return addParachute(simulation, d.strokes, info);
  if (d.label === "zigzag") return addSpring(simulation, d.strokes, info);
  if (d.label === "cannon") return addCannon(simulation, d.strokes, info);
  if (d.label === "helicopter") return addHelicopter(simulation, d.strokes, info);
  if (d.label === "airplane") return addAirplane(simulation, d.strokes, info);
  return addDrawingBody(simulation.world, d.strokes, info);
}

function buildScene(placed: PlacedDrawing[]) {
  return new Simulation((world, simulation) => {
    addBoundaries(world, toMeters(WIDTH), toMeters(HEIGHT));
    for (const d of placed) addPlaced(simulation, d);
  });
}

/** "🚗 a car", "❓ a mystery object" */
function describe(label: string) {
  const { emoji, name } = gameLabel(label); // unknown labels become "mystery object"
  return `${emoji} ${withArticle(name)}`;
}

/** "2 wheels", "1 wheel" */
const wheelCount = (n: number) => `${n} wheel${n === 1 ? "" : "s"}`;

export default function Play() {
  const [placed, setPlaced] = useState<PlacedDrawing[]>([]);
  const [simulation, setSimulation] = useState(() => buildScene([]));
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState(START_MESSAGE);
  const [physicsView, setPhysicsView] = useState(false); // the engine's shapes instead of the drawing
  const [showParts, setShowParts] = useState(true);
  const classifier = useRef<SketchClassifier | null>(null);

  // Load the sketch classifier in the browser (ONNX Runtime can't run on the server)
  useEffect(() => {
    import("@/ml/classifier")
      .then(({ loadClassifier }) => loadClassifier())
      .then((c) => (classifier.current = c))
      .catch(() => setMessage("The AI couldn't load: drawings will still work, without names."));
  }, []);

  /**
   * Work out what one separated piece is and how it should behave.
   * Returns null if it's too tiny to be an object.
   */
  async function recognize(piece: Stroke[], isPulledOutRamp: boolean): Promise<{ drawing: PlacedDrawing; what: string } | null> {
    if (isPulledOutRamp) {
      // A long, nearly straight line pulled out of the drawing: a fixed ramp
      return { drawing: { strokes: piece, label: "line", isStatic: true, wheels: [] }, what: describe("line") };
    }
    const box = boundingBox(piece.flatMap(toPoints));
    if (Math.max(box.width, box.height) < MIN_DRAWING_SIZE_PX) return null; // an accidental mark
    let label = "unknown";
    if (classifier.current) {
      const best = (await classifier.current.classify(renderStrokes(piece))).top[0];
      // Drawings that aren't one of the 12 objects (a square, a house) still get a best guess;
      // only trust it when the model is reasonably sure
      if (best.probability >= MIN_CONFIDENCE) label = best.label;
    }
    // A short ramp must be called "line" AND look like one: one fairly straight stroke.
    // (The model scales every drawing up, so it can't tell a tiny scribble from a long line.)
    const isRamp = label === "line" && isLineLike(piece.map(toPoints));
    if (label === "line" && !isRamp) label = "unknown";
    // Same idea for skateboards: long and flat, so a cup or a box doesn't start rolling
    if (label === "skateboard" && !looksLikeBoard(piece)) label = "unknown";
    const wheels = WHEELED.has(label) ? detectWheels(piece) : [];
    let what = describe(label);
    if (WHEELED.has(label)) what += wheels.length > 0 ? ` with ${wheelCount(wheels.length)}` : " (I couldn't find its wheels)";
    return { drawing: { strokes: piece, label, isStatic: isRamp, wheels }, what };
  }

  async function finishDrawing() {
    if (strokes.length === 0) return;
    // Everything drawn since the last Done: ramps and separate objects
    const { ramps, objects } = splitDrawing(strokes);
    const pieces = [...ramps.map((r) => ({ piece: [r], isRamp: true })),
      ...objects.map((o) => ({ piece: o, isRamp: false }))];

    const added: { drawing: PlacedDrawing; what: string }[] = [];
    for (const { piece, isRamp } of pieces) {
      const result = await recognize(piece, isRamp);
      if (result && addPlaced(simulation, result.drawing)) added.push(result);
    }
    setStrokes([]);
    if (added.length === 0) {
      setMessage("That was too tiny to become an object. Try drawing it bigger!");
      return;
    }
    setPlaced([...placed, ...added.map((a) => a.drawing)]);

    const list = added.map((a) => a.what);
    const sentence = list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
    const drawings = added.map((a) => a.drawing);
    const drives = drawings.some((d) => (VEHICLE_SPECS[d.label]?.motorSpeed ?? 0) > 0 && d.wheels.length > 0);
    const has = (label: string) => drawings.some((d) => d.label === label);
    const moves = drawings.some((d) => !d.isStatic);
    const missingWheels = drawings.some((d) => WHEELED.has(d.label) && d.wheels.length === 0);
    const next = missingWheels ? "Draw wheels as round loops at the bottom."
      : has("cannon") ? "Press Play, then tap the cannon to fire!"
      : drives ? "Press Play and watch it drive!"
      : has("helicopter") ? "Press Play and watch its rotor spin!"
      : has("airplane") ? "Press Play and watch it glide!"
      : has("hot air balloon") ? "Press Play and watch it float up!"
      : has("parachute") ? "Press Play and watch it float down!"
      : has("circle") ? "Press Play and watch it bounce!"
      : has("zigzag") ? "Drop or drive something onto the spring!"
      : moves ? "Press Play to drop it." : "It stays where you drew it.";
    setMessage(`${sentence.replace(/[a-z]/, (c) => c.toUpperCase())}! ${next}`); // "🚗 A car…"
  }

  /** A tap on the canvas while playing: fire the cannon under the finger, if there is one. */
  function tap(x: number, y: number) {
    const cannon = cannonAt(simulation.world, x, y);
    if (cannon && fireCannon(simulation, cannon)) setMessage("Boom! 💥");
  }

  function stopEngines() {
    const stopped = stopAllEngines(simulation.world) + stopAllRotors(simulation.world);
    setMessage(stopped > 0 ? "Engines off: cars roll to a stop and helicopters drop." : "No engines are running.");
  }

  function reset() {
    // Rebuild from the saved drawings: everything goes back to where it was drawn
    setSimulation(buildScene(placed));
    setRunning(false);
  }

  function clearAll() {
    setPlaced([]);
    setStrokes([]);
    setSimulation(buildScene([]));
    setRunning(false);
    setMessage(START_MESSAGE);
  }

  const button = "rounded-lg px-4 py-2 font-medium disabled:opacity-40";
  const secondary = `${button} bg-slate-200 hover:bg-slate-300`;
  const primary = `${button} bg-emerald-600 text-white hover:bg-emerald-700`;

  return (
    <main className="min-h-screen bg-amber-50 p-8 text-slate-800">
      <div className="mb-1 flex items-baseline gap-4">
        <h1 className="text-3xl font-bold">Doodle Lab</h1>
        <Link href="/" className="text-slate-600 underline">
          model tester
        </Link>
      </div>
      <p className="mb-4 text-lg">{message}</p>

      <div className="mb-4 flex flex-wrap gap-2">
        <button className={primary} onClick={finishDrawing} disabled={running || strokes.length === 0}>
          Done
        </button>
        <button className={secondary} onClick={() => setStrokes(strokes.slice(0, -1))}
          disabled={running || strokes.length === 0}>
          Undo stroke
        </button>
        <span className="mx-2 border-l border-slate-300" />
        <button className={primary} onClick={() => setRunning(!running)} disabled={strokes.length > 0}>
          {running ? "Pause" : "Play"}
        </button>
        <button className={secondary} onClick={stopEngines} disabled={!running}>
          Stop engines
        </button>
        <button className={secondary} onClick={reset}>
          Reset
        </button>
        <button className={secondary} onClick={clearAll}>
          Clear all
        </button>
        <label className="ml-2 flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showParts} onChange={(e) => setShowParts(e.target.checked)} />
          Show parts
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={physicsView} onChange={(e) => setPhysicsView(e.target.checked)} />
          Physics view
        </label>
      </div>

      <GameCanvas
        simulation={simulation}
        running={running}
        width={WIDTH}
        height={HEIGHT}
        strokes={strokes}
        onStrokesChange={setStrokes}
        drawingEnabled={!running}
        showParts={showParts}
        onTap={tap}
        physicsView={physicsView}
      />
      <p className="mt-2 text-sm text-slate-500">
        Tip: you can draw several things before pressing Done: things that don&apos;t touch become separate
        objects, and long straight lines become ramps. Bigger wheels drive faster; lumpy wheels ride bumpy;
        bigger balloons rise faster; wider parachutes fall more slowly. Springs with more zigzags launch higher,
        and a cannon fires the way its barrel points (tap it while playing): longer barrels fire faster.
        Helicopters with bigger rotors climb faster; airplanes with bigger wings glide further.
      </p>
    </main>
  );
}
