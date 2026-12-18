/**
 * Building blocks for physics scenes: the level boundaries and simple test objects.
 * All sizes and positions here are in metres (see units.ts).
 */
import { Box, Circle, Edge, Vec2, type Body, type World } from "planck";

export interface Material {
  density: number; // kg per m² (2D): heavier objects for the same size
  friction: number; // 0 = ice, 1 = rubber
  restitution: number; // bounciness: 0 = no bounce, 1 = bounces back fully
}

export const MATERIALS = {
  ground: { density: 0, friction: 0.8, restitution: 0 },
  wood: { density: 1, friction: 0.6, restitution: 0.1 },
  rubber: { density: 0.8, friction: 0.9, restitution: 0.6 },
} satisfies Record<string, Material>;

/** Floor, ceiling and side walls around a width x height (metres) area. The ceiling stops balloons floating away. */
export function addBoundaries(world: World, width: number, height: number): Body {
  const bounds = world.createBody(); // static: never moves
  const m = MATERIALS.ground;
  bounds.createFixture(new Edge(new Vec2(0, height), new Vec2(width, height)), m); // floor
  bounds.createFixture(new Edge(new Vec2(0, 0), new Vec2(width, 0)), m); // ceiling
  bounds.createFixture(new Edge(new Vec2(0, 0), new Vec2(0, height)), m); // left wall
  bounds.createFixture(new Edge(new Vec2(width, 0), new Vec2(width, height)), m); // right wall
  return bounds;
}

export function addBall(world: World, x: number, y: number, radius: number, material = MATERIALS.rubber): Body {
  const ball = world.createDynamicBody(new Vec2(x, y));
  ball.createFixture(new Circle(radius), material);
  return ball;
}

export function addBox(world: World, x: number, y: number, width: number, height: number, angle = 0,
  material = MATERIALS.wood): Body {
  const box = world.createDynamicBody({ position: new Vec2(x, y), angle });
  box.createFixture(new Box(width / 2, height / 2), material);
  return box;
}

/** A fixed (static) slope from (x1, y1) to (x2, y2): what a drawn ramp will become. */
export function addRamp(world: World, x1: number, y1: number, x2: number, y2: number): Body {
  const ramp = world.createBody();
  ramp.createFixture(new Edge(new Vec2(x1, y1), new Vec2(x2, y2)), MATERIALS.ground);
  return ramp;
}
