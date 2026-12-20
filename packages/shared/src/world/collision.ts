import type { Vec3 } from '../util/math.ts';

/** Axis-aligned box, min/max corners in world metres. */
export interface Aabb {
  min: Vec3;
  max: Vec3;
}

export interface RayHit {
  distance: number;
  box: Aabb;
}

export interface MoveResult {
  pos: Vec3;
  /** Downward movement was stopped by something underfoot. */
  grounded: boolean;
  /** Upward movement was stopped by something overhead. */
  hitCeiling: boolean;
}

/**
 * The only way sim code asks about collision. A physics library can sit behind
 * this later (see docs/PLAN.md section 7) without touching callers.
 */
export interface CollisionWorld {
  /** Moves an upright cylinder (feet at pos) by delta, sliding along walls. */
  moveAndSlide(pos: Vec3, delta: Vec3, radius: number, height: number): MoveResult;
  /** First solid hit along a ray within maxDistance, or null. dir need not be normalised. */
  raycast(origin: Vec3, dir: Vec3, maxDistance: number): RayHit | null;
  /** True if the cylinder at pos overlaps anything solid. */
  overlap(pos: Vec3, radius: number, height: number): boolean;
}

export function aabb(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Aabb {
  return { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } };
}

export function pointInAabb(p: Vec3, b: Aabb): boolean {
  return (
    p.x >= b.min.x &&
    p.x <= b.max.x &&
    p.y >= b.min.y &&
    p.y <= b.max.y &&
    p.z >= b.min.z &&
    p.z <= b.max.z
  );
}

export function cylinderHitsBox(p: Vec3, r: number, h: number, b: Aabb): boolean {
  if (p.y + h <= b.min.y || p.y >= b.max.y) return false;
  const cx = Math.max(b.min.x, Math.min(p.x, b.max.x));
  const cz = Math.max(b.min.z, Math.min(p.z, b.max.z));
  const dx = p.x - cx;
  const dz = p.z - cz;
  return dx * dx + dz * dz < r * r;
}

const EPS = 1e-6;

/**
 * Collision against a static list of boxes plus named dynamic boxes (doors)
 * that can be switched on and off.
 */
export class BoxCollisionWorld implements CollisionWorld {
  private readonly dynamic = new Map<string, Aabb>();

  constructor(readonly boxes: readonly Aabb[]) {}

  /** Adds, replaces or (with null) removes a dynamic solid. */
  setDynamic(key: string, box: Aabb | null): void {
    if (box) this.dynamic.set(key, box);
    else this.dynamic.delete(key);
  }

  private *all(): Iterable<Aabb> {
    yield* this.boxes;
    yield* this.dynamic.values();
  }

  overlap(pos: Vec3, radius: number, height: number): boolean {
    for (const b of this.all()) if (cylinderHitsBox(pos, radius, height, b)) return true;
    return false;
  }

  moveAndSlide(pos: Vec3, delta: Vec3, radius: number, height: number): MoveResult {
    let p = { ...pos };
    let grounded = false;
    let hitCeiling = false;

    // Vertical first, so landing happens before sliding.
    if (delta.y !== 0) {
      const next = { ...p, y: p.y + delta.y };
      for (const b of this.all()) {
        if (!cylinderHitsBox(next, radius, height, b)) continue;
        if (delta.y < 0) {
          next.y = Math.max(next.y, b.max.y);
          grounded = true;
        } else {
          next.y = Math.min(next.y, b.min.y - height);
          hitCeiling = true;
        }
      }
      if (!this.overlap(next, radius, height)) p = next;
      else if (delta.y < 0) grounded = true;
    }

    // Then one horizontal axis at a time so the mover slides along walls.
    for (const axis of ['x', 'z'] as const) {
      const d = delta[axis];
      if (d === 0) continue;
      const next = { ...p, [axis]: p[axis] + d };
      let blocked = false;
      for (const b of this.all()) {
        if (!cylinderHitsBox(next, radius, height, b)) continue;
        blocked = true;
        if (d > 0) next[axis] = Math.min(next[axis], b.min[axis] - radius - EPS);
        else next[axis] = Math.max(next[axis], b.max[axis] + radius + EPS);
      }
      if (blocked && this.overlap(next, radius, height)) continue;
      p = next;
    }
    return { pos: p, grounded, hitCeiling };
  }

  raycast(origin: Vec3, dir: Vec3, maxDistance: number): RayHit | null {
    const len = Math.hypot(dir.x, dir.y, dir.z);
    if (len === 0) return null;
    const d = { x: dir.x / len, y: dir.y / len, z: dir.z / len };
    let best: RayHit | null = null;
    for (const box of this.all()) {
      let tmin = 0;
      let tmax = maxDistance;
      let hit = true;
      for (const a of ['x', 'y', 'z'] as const) {
        if (Math.abs(d[a]) < 1e-12) {
          if (origin[a] < box.min[a] || origin[a] > box.max[a]) {
            hit = false;
            break;
          }
          continue;
        }
        let t1 = (box.min[a] - origin[a]) / d[a];
        let t2 = (box.max[a] - origin[a]) / d[a];
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) {
          hit = false;
          break;
        }
      }
      if (hit && (!best || tmin < best.distance)) best = { distance: tmin, box };
    }
    return best;
  }
}
