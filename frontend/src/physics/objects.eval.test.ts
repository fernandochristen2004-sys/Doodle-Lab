/**
 * Reports on my own drawings (data/eval/my_drawings.json, made with the test kit):
 *   1. how my balls, balloons and parachutes behave
 *   2. where my cannons aim and how strong my springs are
 *   3. how my helicopters and airplanes fly
 *
 * Run it with:  npx vitest run src/physics/objects.eval.test.ts --reporter=verbose
 * It's skipped automatically if the file isn't there.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Body } from "planck";
import type { Stroke } from "../ml/render";
import { cannonSpeed, findBarrel } from "./cannon";
import { addAirplane, addHelicopter, analyzeAirplane, findRotor, glideRatio } from "./flying";
import { analyzeSpring, springLaunchSpeed } from "./spring";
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

  it("aims my cannons and measures my springs", () => {
    const { drawings } = JSON.parse(readFileSync(FILE, "utf8")) as {
      drawings: { label: string; strokes: Stroke[] }[];
    };
    const lines: string[] = [];
    const f = (n: number) => n.toFixed(1);
    const degrees = (dx: number, dy: number) => Math.round((Math.atan2(-dy, dx) * 180) / Math.PI); // 0 = right, 90 = up

    lines.push("Cannons (aim: 0° = right, 90° = straight up; barrel length; firing speed):");
    for (const d of drawings.filter((x) => x.label === "cannon")) {
      const b = findBarrel(d.strokes)!;
      const aim = degrees(b.muzzle[0] - b.breech[0], b.muzzle[1] - b.breech[1]);
      lines.push(`  aim ${aim}°, barrel ${f(toMeters(b.length))} m -> ${f(cannonSpeed(toMeters(b.length)))} m/s`);
    }
    lines.push("Springs (zigzag corners, height, launch direction, launch speed):");
    for (const d of drawings.filter((x) => x.label === "zigzag")) {
      const s = analyzeSpring(d.strokes)!;
      const speed = springLaunchSpeed(s.corners, toMeters(s.height));
      lines.push(`  ${s.corners} corners, ${f(toMeters(s.height))} m tall, launches at ${degrees(s.direction[0], s.direction[1])}° -> ${f(speed)} m/s`);
    }
    console.log(`\n${lines.join("\n")}\n`);
    expect(lines.length).toBeGreaterThan(2);
  });

  it("flies my helicopters and airplanes", () => {
    const { drawings } = JSON.parse(readFileSync(FILE, "utf8")) as {
      drawings: { label: string; strokes: Stroke[] }[];
    };
    const lines: string[] = [];
    const f = (n: number) => n.toFixed(1);

    lines.push("Helicopters (rotor strokes and span, climbing speed after 3 s, tilt):");
    for (const d of drawings.filter((x) => x.label === "helicopter")) {
      const rotor = findRotor(d.strokes);
      const r = watch(addHelicopter, d.strokes, d.label, 3);
      const found = rotor ? `rotor = stroke ${rotor.rotorStrokes.join("+")}, ${f(toMeters(rotor.span))} m` : "no rotor found";
      lines.push(`  ${found} -> climbing ${r ? f(-r.vy) : "?"} m/s, tilt ${r ? f(r.angleDeg) : "?"}°`);
    }
    lines.push("Airplanes (wing area / body area, glide ratio, direction):");
    for (const d of drawings.filter((x) => x.label === "airplane")) {
      const a = analyzeAirplane(d.strokes)!;
      const flight = watch(addAirplane, d.strokes, d.label, 0.1) !== null;
      lines.push(`  wings ${f(a.wingArea / a.bodyArea)}x the body -> glides ${f(glideRatio(a.wingArea, a.bodyArea))} m forward per metre down, flies ${a.direction > 0 ? "right" : "left"}${flight ? "" : " (no body!)"}`);
    }
    console.log(`\n${lines.join("\n")}\n`);
    expect(lines.length).toBeGreaterThan(2);
  });
});
