import { describe, expect, it } from 'vitest';
import { FURNITURE } from '../content/furniture.ts';
import { TUNING } from '../content/tuning.ts';
import {
  BUILDING_DEPTH,
  BUILDING_WIDTH,
  ROOF_INDEX,
  ROOF_Y,
  buildingCollision,
  generateBuilding,
  reachableRooms,
  roomAt,
  roomIndex,
} from './building.ts';

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);
const B = TUNING.building;

describe('generateBuilding', () => {
  it('is deterministic for a seed', () => {
    expect(generateBuilding(1234)).toEqual(generateBuilding(1234));
    expect(generateBuilding(1234)).not.toEqual(generateBuilding(1235));
  });

  it('connects every room and the roof, for many seeds', () => {
    for (const seed of SEEDS) {
      const b = generateBuilding(seed);
      expect(b.rooms).toHaveLength(
        TUNING.building.gridX * TUNING.building.gridZ * TUNING.building.floors,
      );
      const seen = reachableRooms(b, roomIndex(0, 0, 0));
      expect(seen.size, `seed ${seed}`).toBe(b.rooms.length + 1);
      expect(seen.has(ROOF_INDEX)).toBe(true);
    }
  });

  it('has the tuned number of ladders per floor boundary and one to the roof', () => {
    for (const seed of SEEDS) {
      const b = generateBuilding(seed);
      for (let f = 0; f < B.floors - 1; f++) {
        const n = b.ladders.filter((l) => b.rooms[l.from]!.floor === f).length;
        expect(n).toBeGreaterThanOrEqual(B.verticalLinksMin);
        expect(n).toBeLessThanOrEqual(B.verticalLinksMax);
      }
      expect(b.ladders.filter((l) => l.to === ROOF_INDEX)).toHaveLength(1);
    }
  });

  it('only puts doors between horizontal neighbours on the same floor', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      for (const d of generateBuilding(seed).doors) {
        const a = generateBuilding(seed).rooms[d.a]!;
        const c = generateBuilding(seed).rooms[d.b]!;
        expect(a.floor).toBe(c.floor);
        expect(Math.abs(a.ix - c.ix) + Math.abs(a.iz - c.iz)).toBe(1);
      }
    }
  });

  it('keeps solid furniture out of hatches and spawns clear', () => {
    for (const seed of SEEDS) {
      const b = generateBuilding(seed);
      const world = buildingCollision(b);
      for (const s of b.spawns) {
        expect(world.overlap(s, TUNING.player.radius, TUNING.player.height)).toBe(false);
      }
      for (const l of b.ladders) {
        for (const f of b.furniture) {
          if (!FURNITURE[f.kind].solid) continue;
          const v = l.volume;
          const overlaps =
            f.box.min.x < v.max.x &&
            f.box.max.x > v.min.x &&
            f.box.min.z < v.max.z &&
            f.box.max.z > v.min.z &&
            f.box.min.y < v.max.y &&
            f.box.max.y > v.min.y;
          expect(overlaps, `seed ${seed}`).toBe(false);
        }
      }
    }
  });

  it('places spawns in opposite ground-floor corner rooms', () => {
    const b = generateBuilding(99);
    expect(roomAt(b.spawns[0]!)).toBe(roomIndex(0, 0, 0));
    expect(roomAt(b.spawns[1]!)).toBe(
      roomIndex(TUNING.building.gridX - 1, TUNING.building.gridZ - 1, 0),
    );
  });
});

describe('roomAt', () => {
  it('maps room centres to their index and the roof', () => {
    const b = generateBuilding(5);
    for (const r of b.rooms) {
      const c = {
        x: (r.bounds.min.x + r.bounds.max.x) / 2,
        y: r.bounds.min.y,
        z: (r.bounds.min.z + r.bounds.max.z) / 2,
      };
      expect(roomAt(c)).toBe(r.index);
    }
    expect(roomAt({ x: BUILDING_WIDTH / 2, y: ROOF_Y, z: BUILDING_DEPTH / 2 })).toBe(ROOF_INDEX);
    expect(roomAt({ x: -1, y: 0, z: 1 })).toBe(-1);
  });
});
