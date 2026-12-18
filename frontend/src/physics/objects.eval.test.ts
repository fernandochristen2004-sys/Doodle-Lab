/**
 * Report: how my own drawn balls, balloons and parachutes behave
 * (data/eval/my_drawings.json, made with the test kit).
 *
 * Run it with:  npx vitest run src/physics/objects.eval.test.ts --reporter=verbose
 * It's skipped automatically if the file isn't there.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Body } from "planck";
import type { Stroke } from "../ml/render";
import { addBalloon, addDrawnBall, addParachute, ballCircle, balloonEnvelope, parachuteCanopy } from "./objects";
import { addBoundaries } from "./scene";
import { Simulation } from "./simulation";
import { toMeters } from "./units";

const FILE = join(__dirname, "..", "..", "..", "data", "eval", "my_drawings.json");

type Add = (s: Simulation, strokes: Stroke[], info: { label: string }) => Body | null;

/** Drop the drawing into a tall room (so nothing hits the floor or ceiling too soon) and watch it. */
function watch(add: Add, strokes: Stroke[], label: string, seconds: number) {
  let body: Body | null = null;
  const sim = new Simulation((world, s) => {
    addBoundaries(world, 100, 60);
    // Move the drawing to the middle of the tall room
    const moved = strokes.map(([xs, ys]) => [xs, ys.map((y) => y + 1000)] as Stroke);
    body = add(s, moved, { label });
  });
  const b = body as Body | null;
  if (!b) return null;
  for (let i = 0; i < seconds * 60; i++) sim.step();
  return { vy: b.getLinearVelocity().y, angleDeg: (b.getAngle() * 180) / Math.PI };
}

describe.skipIf(!existsSync(FILE))("my balls, balloons and parachutes", () => {
  it("prints a report", () => {
    const { drawings } = JSON.parse(readFileSync(FILE, "utf8")) as {
      drawings: { label: string; strokes: Stroke[] }[];
    };
    const of = (label: string) => drawings.filter((d) => d.label === label);
    const lines: string[] = [];
    const f = (n: number) => n.toFixed(1);

    lines.push("Balls (fitted radius):");
    for (const d of of("circle")) {
      const c = ballCircle(d.strokes)!;
      lines.push(`  radius ${f(toMeters(c.radius))} m  (${d.strokes.length} strokes)`);
    }
    lines.push("Hot air balloons (envelope size, rising speed after 2 s, tilt):");
    for (const d of of("hot air balloon")) {
      const e = balloonEnvelope(d.strokes)!;
      const r = watch(addBalloon, d.strokes, d.label, 2);
      lines.push(`  envelope ${f(toMeters(e.size))} m -> rising ${r ? f(-r.vy) : "?"} m/s, tilt ${r ? f(r.angleDeg) : "?"}°`);
    }
    lines.push("Parachutes (canopy width, falling speed after 3 s, tilt; a plain drop would be 30 m/s):");
    for (const d of of("parachute")) {
      const c = parachuteCanopy(d.strokes)!;
      const r = watch(addParachute, d.strokes, d.label, 3);
      lines.push(`  canopy ${f(toMeters(c.width))} m -> falling ${r ? f(r.vy) : "?"} m/s, tilt ${r ? f(r.angleDeg) : "?"}°`);
    }
    console.log(`\n${lines.join("\n")}\n`);
    expect(of("circle").every((d) => watch(addDrawnBall, d.strokes, d.label, 0.1) !== null)).toBe(true);
  });
});
