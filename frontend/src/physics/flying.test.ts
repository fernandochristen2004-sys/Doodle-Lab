import { describe, expect, it } from "vitest";
import { RevoluteJoint, type Body } from "planck";
import type { Stroke } from "../ml/render";
import {
  addAirplane, addHelicopter, analyzeAirplane, findRotor, glideRatio, rotorLift, stopAllRotors,
  ROTOR_SPEED, type AirplanePart, type HelicopterPart,
} from "./flying";
import { addBoundaries } from "./scene";
import { Simulation } from "./simulation";
import { toMeters } from "./units";

const W = 800;
const H = 450;

function ellipse(cx: number, cy: number, rx: number, ry: number, n = 30): Stroke {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= n; i++) {
    xs.push(Math.round(cx + rx * Math.cos((2.1 * Math.PI * i) / n)));
    ys.push(Math.round(cy + ry * Math.sin((2.1 * Math.PI * i) / n)));
  }
  return [xs, ys];
}
const line = (x1: number, y1: number, x2: number, y2: number): Stroke => [[x1, x2], [y1, y2]];

/** A helicopter: a cabin, a tail, a mast and a rotor line of `rotor` px across. */
function helicopter(cx: number, cy: number, rotor = 120): Stroke[] {
  return [
    ellipse(cx, cy, 45, 30), // cabin
    line(cx + 45, cy, cx + 110, cy - 5), // tail
    line(cx, cy - 30, cx, cy - 50), // mast
    line(cx - rotor / 2, cy - 52, cx + rotor / 2, cy - 52), // rotor blades
  ];
}

/** An airplane: a long body, a wing of `wing` px² roughly, and an optional tail fin on one end. */
function airplane(x: number, y: number, wingSize: number, finOn: "left" | "right" | "none" = "none"): Stroke[] {
  const strokes: Stroke[] = [ellipse(x + 80, y, 80, 16)];
  if (wingSize > 0) strokes.push(ellipse(x + 80, y + 10, wingSize, wingSize / 3));
  if (finOn === "left") strokes.push([[x + 5, x + 10, x + 30], [y - 5, y - 45, y - 8]]);
  if (finOn === "right") strokes.push([[x + 155, x + 150, x + 130], [y - 5, y - 45, y - 8]]);
  return strokes;
}

function scene(build: (s: Simulation) => Body | null, width = W) {
  let body: Body | null = null;
  const sim = new Simulation((world, s) => {
    addBoundaries(world, toMeters(width), toMeters(H));
    body = build(s);
  });
  return { sim, body: body as Body | null };
}

const run = (sim: Simulation, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) sim.step();
};

describe("helicopter", () => {
  it("finds the rotor above the cabin, and the top of the mast as its hub", () => {
    const rotor = findRotor(helicopter(300, 300))!;
    expect(rotor.rotorStrokes).toEqual([3]); // the blades, not the mast or the tail
    expect(rotor.hub[0]).toBeCloseTo(300, 0);
    expect(rotor.hub[1]).toBeCloseTo(250, 0);
    expect(rotor.span).toBeCloseTo(120, -1);
  });

  it("finds the rotor when the cabin is an open line (not a closed loop)", () => {
    // Like a real drawing: an open dome for the cabin, closed skids below, a flower rotor on top
    const dome: Stroke = [[230, 240, 270, 320, 360, 370], [400, 340, 310, 310, 340, 400]]; // open at the bottom
    const skids = ellipse(300, 440, 90, 12);
    const flower = [ellipse(280, 270, 25, 12), ellipse(320, 270, 25, 12)];
    const rotor = findRotor([dome, skids, ...flower])!;
    expect(rotor.rotorStrokes).toEqual([2, 3]); // the flower only, not the cabin or skids
  });

  it("finds the rotor when it's drawn bigger than the cabin", () => {
    const cabin = ellipse(300, 380, 60, 40);
    const bigRotor: Stroke = [[160, 300, 440, 300, 160], [300, 265, 300, 335, 300]]; // a closed blade, bigger than the cabin
    const skids = ellipse(300, 440, 80, 10);
    const rotor = findRotor([bigRotor, cabin, skids])!;
    expect(rotor.rotorStrokes).toEqual([0]);
    expect(rotor.span).toBeGreaterThan(250);
  });

  it("spins its rotor around the hub", () => {
    const { sim, body } = scene((s) => addHelicopter(s, helicopter(400, 380), { label: "helicopter" }));
    run(sim, 1.5);
    let joint: RevoluteJoint | null = null;
    for (let j = sim.world.getJointList(); j; j = j.getNext()) if (j instanceof RevoluteJoint) joint = j;
    expect(joint).not.toBeNull();
    expect(joint!.getBodyA()).toBe(body);
    expect(Math.abs(joint!.getJointSpeed())).toBeCloseTo(ROTOR_SPEED, 0);
  });

  it("waits for the rotor to speed up, then lifts off and rises", () => {
    const { sim, body } = scene((s) => addHelicopter(s, helicopter(400, 380), { label: "helicopter" }));
    const startY = body!.getPosition().y;
    run(sim, 0.3);
    expect(body!.getPosition().y).toBeGreaterThan(startY - 0.05); // not yet: still spinning up
    run(sim, 3);
    expect(body!.getPosition().y).toBeLessThan(startY - 1); // more than 1 m up
  });

  it("lifts more strongly with a bigger rotor", () => {
    expect(rotorLift(10, 4)).toBeGreaterThan(rotorLift(10, 2));
    const climb = (rotor: number) => {
      const { sim, body } = scene((s) => addHelicopter(s, helicopter(400, 380, rotor), { label: "helicopter" }));
      const y = body!.getPosition().y;
      run(sim, 3);
      return y - body!.getPosition().y;
    };
    expect(climb(200)).toBeGreaterThan(climb(60) * 1.5);
  });

  it("stays upright while it flies", () => {
    const { sim, body } = scene((s) => addHelicopter(s, helicopter(400, 380), { label: "helicopter" }));
    run(sim, 3);
    expect(Math.abs(body!.getAngle())).toBeLessThan(0.2);
  });

  it("drops when its engine is stopped, and the rotor slows down", () => {
    const { sim, body } = scene((s) => addHelicopter(s, helicopter(400, 380), { label: "helicopter" }));
    run(sim, 3);
    const high = body!.getPosition().y;
    expect(stopAllRotors(sim.world)).toBe(1);
    expect(stopAllRotors(sim.world)).toBe(0); // already stopped
    run(sim, 3);
    expect(body!.getPosition().y).toBeGreaterThan(high + 1); // came down more than 1 m
  });

  it("just hovers without a rotor (nothing drawn above the cabin)", () => {
    const { sim, body } = scene((s) => addHelicopter(s, [ellipse(400, 150, 45, 30)], { label: "helicopter" }));
    run(sim, 4); // it sinks a little while the engine speeds up, then holds still in the air
    expect(Math.abs(body!.getLinearVelocity().y)).toBeLessThan(0.1);
    expect(body!.getPosition().y).toBeLessThan(toMeters(H) - 1);
    expect((body!.getUserData() as HelicopterPart).rotorSpan).toBe(0);
  });
});

describe("airplane", () => {
  it("glides further with bigger wings", () => {
    expect(glideRatio(0, 1000)).toBe(2);
    expect(glideRatio(1000, 1000)).toBe(6);
    expect(glideRatio(5000, 1000)).toBe(6); // capped
    const small = analyzeAirplane(airplane(100, 100, 30))!;
    const big = analyzeAirplane(airplane(100, 100, 75))!;
    expect(glideRatio(big.wingArea, big.bodyArea)).toBeGreaterThan(glideRatio(small.wingArea, small.bodyArea));
  });

  it("flies away from its tail fin, and to the right if it has none", () => {
    expect(analyzeAirplane(airplane(100, 100, 50, "left"))!.direction).toBe(1);
    expect(analyzeAirplane(airplane(100, 100, 50, "right"))!.direction).toBe(-1);
    expect(analyzeAirplane(airplane(100, 100, 50, "none"))!.direction).toBe(1);
  });

  it("glides forward and slowly comes down", () => {
    const { sim, body } = scene((s) => addAirplane(s, airplane(40, 60, 70, "left"), { label: "airplane" }), 4000);
    const start = body!.getPosition().clone();
    run(sim, 2);
    const forward = body!.getPosition().x - start.x;
    const down = body!.getPosition().y - start.y;
    expect(forward).toBeGreaterThan(6); // about 6 m/s forward
    expect(down).toBeGreaterThan(0.3); // coming down...
    expect(down).toBeLessThan(forward / 2); // ...but gliding, not falling (a drop would be 20 m)
  });

  it("travels further before landing with bigger wings", () => {
    const flight = (wing: number) => {
      const { sim, body } = scene((s) => addAirplane(s, airplane(40, 100, wing, "left"), { label: "airplane" }), 4000);
      const x = body!.getPosition().x;
      run(sim, 8);
      return body!.getPosition().x - x;
    };
    expect(flight(80)).toBeGreaterThan(flight(0) * 1.4);
  });

  it("flies left when its tail is on the right", () => {
    const { sim, body } = scene((s) => addAirplane(s, airplane(600, 60, 60, "right"), { label: "airplane" }));
    const x = body!.getPosition().x;
    run(sim, 1);
    expect(body!.getPosition().x).toBeLessThan(x - 3);
    expect((body!.getUserData() as AirplanePart).direction).toBe(-1);
  });
});
