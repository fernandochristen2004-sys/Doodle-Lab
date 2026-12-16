/**
 * Report: how well does wheel detection work on my own real drawings?
 * Reads data/eval/my_drawings.json (made with the test kit) and prints, for every
 * car, truck, bicycle and skateboard, how many wheels were found.
 *
 * Run it with:  npx vitest run src/physics/parts.eval.test.ts --reporter=verbose
 * It's skipped automatically if the file isn't there.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectWheels, looksLikeBoard } from "./parts";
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
});
