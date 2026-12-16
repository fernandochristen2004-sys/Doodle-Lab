/**
 * Reports on my own real drawings (data/eval/my_drawings.json, made with the test kit):
 *   1. wheel detection: how many wheels were found in every car, truck, bicycle and skateboard
 *   2. driving: how far each car, truck and bicycle drives in 4 seconds, and whether it tips over
 *
 * Run it with:  npx vitest run src/physics/parts.eval.test.ts --reporter=verbose
 * It's skipped automatically if the file isn't there.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectWheels, looksLikeBoard } from "./parts";
import { addBoundaries } from "./scene";
import { Simulation } from "./simulation";
import { addVehicle, VEHICLE_SPECS, type Vehicle } from "./vehicle";
import type { Stroke } from "../ml/render";

const FILE = join(__dirname, "..", "..", "..", "data", "eval", "my_drawings.json");
const VEHICLES = ["car", "truck", "bicycle", "skateboard"];

describe.skipIf(!existsSync(FILE))("wheel detection on my own drawings", () => {
  it("prints a report", () => {
    const { drawings } = JSON.parse(readFileSync(FILE, "utf8")) as {
      drawings: { label: string; strokes: Stroke[] }[];
    };
    const lines: string[] = [];
    let withTwoPlus = 0;
    let total = 0;
    for (const label of VEHICLES) {
      const mine = drawings.filter((d) => d.label === label);
      const counts = mine.map((d) => detectWheels(d.strokes).length);
      total += mine.length;
      withTwoPlus += counts.filter((n) => n >= 2).length;
      const boards = label === "skateboard"
        ? `  (looks like a board: ${mine.filter((d) => looksLikeBoard(d.strokes)).length}/${mine.length})`
        : "";
      lines.push(`${label.padEnd(11)} wheels found per drawing: [${counts.join(", ")}]${boards}`);
    }
    lines.push(`\n${withTwoPlus}/${total} vehicle drawings have 2 or more wheels detected`);
    console.log(`\n${lines.join("\n")}\n`);
    expect(total).toBeGreaterThan(0);
  });

  it("drives my vehicles", () => {
    const { drawings } = JSON.parse(readFileSync(FILE, "utf8")) as {
      drawings: { label: string; strokes: Stroke[] }[];
    };
    const lines: string[] = [];
    let flipped = 0;
    let total = 0;
    for (const label of ["car", "truck", "bicycle"]) {
      const results = drawings.filter((d) => d.label === label).map((d) => {
        const wheels = detectWheels(d.strokes);
        if (wheels.length === 0) return "no wheels";
        let vehicle: Vehicle | null = null;
        const sim = new Simulation((world, s) => {
          addBoundaries(world, 100, 11.25);
          vehicle = addVehicle(world, d.strokes, wheels, { label }, VEHICLE_SPECS[label], s);
        });
        const v = vehicle as Vehicle | null;
        if (!v) return "no body";
        let maxTilt = 0;
        for (let i = 0; i < 60; i++) sim.step(); // land
        const x0 = v.chassis.getPosition().x;
        for (let i = 0; i < 240; i++) {
          sim.step();
          maxTilt = Math.max(maxTilt, Math.abs(v.chassis.getAngle()));
        }
        total++;
        const tipped = maxTilt > Math.PI / 4;
        if (tipped) flipped++;
        return `${(v.chassis.getPosition().x - x0).toFixed(1)} m${tipped ? " (tipped over)" : ""}`;
      });
      lines.push(`${label.padEnd(8)} distance in 4 s: ${results.join(", ")}`);
    }
    lines.push(`\n${total - flipped}/${total} drove without tipping over`);
    console.log(`\n${lines.join("\n")}\n`);
    expect(total).toBeGreaterThan(0);
  });
});
