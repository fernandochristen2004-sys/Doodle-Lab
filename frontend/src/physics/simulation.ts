/**
 * The physics simulation: a Planck.js (Box2D) world advanced in fixed time steps.
 *
 * Why fixed steps: the screen's frame rate varies (60 Hz, 120 Hz, slow devices,
 * background tabs). If each frame advanced the world by "however long the frame
 * took", the same drawing would behave slightly differently every time. Advancing
 * by exactly 1/60 s per step makes the simulation deterministic: the same
 * starting world + the same number of steps = the same result. Race replays
 * depend on that.
 */
import { World, Vec2 } from "planck";

export const TIME_STEP = 1 / 60; // seconds of simulated time per step
export const VELOCITY_ITERATIONS = 8; // solver accuracy (Box2D's recommended values)
export const POSITION_ITERATIONS = 3;
export const GRAVITY = 10; // m/s², pointing down the screen (+y)

/** Called before every step with the step number, e.g. to speed up a motor gradually. */
export type Controller = (step: number) => void;

export class Simulation {
  readonly world: World;
  private steps = 0;
  private readonly controllers: Controller[] = [];

  constructor(build: (world: World, simulation: Simulation) => void) {
    this.world = new World({ gravity: new Vec2(0, GRAVITY) });
    build(this.world, this);
  }

  /** Run `controller` before every step. Controllers only depend on the step number, so it stays deterministic. */
  addController(controller: Controller): void {
    this.controllers.push(controller);
  }

  /** Advance the world by exactly one fixed step. */
  step(): void {
    for (const controller of this.controllers) controller(this.steps);
    this.world.step(TIME_STEP, VELOCITY_ITERATIONS, POSITION_ITERATIONS);
    this.steps++;
  }

  get stepCount(): number {
    return this.steps;
  }

  /** Simulated time so far, in seconds. */
  get time(): number {
    return this.steps * TIME_STEP;
  }
}

/**
 * Turns real elapsed time (from the screen's animation frames) into a whole
 * number of fixed simulation steps. Leftover time is carried to the next frame.
 */
export class FixedStepper {
  private accumulator = 0;

  constructor(
    private readonly stepOnce: () => void,
    private readonly dt = TIME_STEP,
    private readonly maxStepsPerFrame = 5,
  ) {}

  /** Call once per animation frame with the real seconds since the last frame. Returns steps taken. */
  advance(elapsedSeconds: number): number {
    // A long pause (tab in the background) shouldn't make the game fast-forward
    this.accumulator += Math.min(Math.max(elapsedSeconds, 0), 0.25);
    let steps = 0;
    while (this.accumulator >= this.dt && steps < this.maxStepsPerFrame) {
      this.stepOnce();
      this.accumulator -= this.dt;
      steps++;
    }
    // If the device can't keep up, drop the backlog instead of falling further behind
    if (steps === this.maxStepsPerFrame) this.accumulator = 0;
    return steps;
  }

  reset(): void {
    this.accumulator = 0;
  }
}
