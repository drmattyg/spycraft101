import { describe, expect, it } from 'vitest';
import { BoxCollisionWorld } from './collision.ts';

const world = new BoxCollisionWorld([{ min: { x: 4, y: 0, z: -1 }, max: { x: 5, y: 2, z: 1 } }]);

describe('BoxCollisionWorld', () => {
  it('raycasts to the nearest face', () => {
    const hit = world.raycast({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 10);
    expect(hit?.distance).toBeCloseTo(4);
  });

  it('misses beyond max distance or above the box', () => {
    expect(world.raycast({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 3)).toBeNull();
    expect(world.raycast({ x: 0, y: 3, z: 0 }, { x: 1, y: 0, z: 0 }, 10)).toBeNull();
  });

  it('detects overlap with a cylinder', () => {
    expect(world.overlap({ x: 3.8, y: 0, z: 0 }, 0.3, 1.7)).toBe(true);
    expect(world.overlap({ x: 3.6, y: 0, z: 0 }, 0.3, 1.7)).toBe(false);
    expect(world.overlap({ x: 4.5, y: 2.1, z: 0 }, 0.3, 1.7)).toBe(false);
  });
});
