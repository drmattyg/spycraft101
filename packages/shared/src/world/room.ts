import { TUNING } from '../content/tuning.ts';
import type { Vec3 } from '../util/math.ts';
import { BoxCollisionWorld, type Aabb } from './collision.ts';

/** Static geometry the client draws and the server collides against. */
export interface RoomGeometry {
  /** Floor spans x and z in [0, size]. */
  size: number;
  height: number;
  walls: Aabb[];
  furniture: Aabb[];
  spawns: Vec3[];
}

/**
 * M0 placeholder: one empty room with a crate in the middle.
 * Phase 1.1 replaces this with the seeded 3x3x3 generator.
 */
export function createTestRoom(): RoomGeometry {
  const { size, height, wallThickness: t } = TUNING.room;
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Aabb => ({
    min: { x: x0, y: y0, z: z0 },
    max: { x: x1, y: y1, z: z1 },
  });
  const walls = [
    box(-t, 0, -t, size + t, height, 0), // north
    box(-t, 0, size, size + t, height, size + t), // south
    box(-t, 0, 0, 0, height, size), // west
    box(size, 0, 0, size + t, height, size), // east
  ];
  const c = size / 2;
  const furniture = [box(c - 0.5, 0, c - 0.5, c + 0.5, 1, c + 0.5)];
  const inset = TUNING.player.spawnInset;
  const spawns = [
    { x: inset, y: 0, z: inset },
    { x: size - inset, y: 0, z: size - inset },
  ];
  return { size, height, walls, furniture, spawns };
}

export function collisionWorldFor(room: RoomGeometry): BoxCollisionWorld {
  return new BoxCollisionWorld([...room.walls, ...room.furniture]);
}
