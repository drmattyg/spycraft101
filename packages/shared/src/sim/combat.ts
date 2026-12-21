import { TUNING } from '../content/tuning.ts';
import type { Vec3 } from '../util/math.ts';

/**
 * Distance along a horizontal ray from `origin` (direction dx, dz, unit length)
 * to an upright cylinder at `feet`, or null if it misses. The ray's height must
 * lie within the cylinder's height.
 */
export function rayHitsCylinder(
  origin: Vec3,
  dx: number,
  dz: number,
  feet: Vec3,
  radius: number = TUNING.player.radius,
  height: number = TUNING.player.height,
): number | null {
  if (origin.y < feet.y || origin.y > feet.y + height) return null;
  const ox = origin.x - feet.x;
  const oz = origin.z - feet.z;
  const b = ox * dx + oz * dz;
  const c = ox * ox + oz * oz - radius * radius;
  if (c <= 0) return 0; // starts inside
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : null;
}

/**
 * Distance along a 3D ray (unit direction) to an upright cylinder at `feet`,
 * or null if it misses.
 */
export function rayHitsCylinder3(
  origin: Vec3,
  dir: Vec3,
  feet: Vec3,
  radius: number = TUNING.player.radius,
  height: number = TUNING.player.height,
): number | null {
  const ox = origin.x - feet.x;
  const oz = origin.z - feet.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  const c = ox * ox + oz * oz - radius * radius;
  let t0: number;
  let t1: number;
  if (a < 1e-9) {
    if (c > 0) return null;
    t0 = 0;
    t1 = Infinity;
  } else {
    const b = ox * dir.x + oz * dir.z;
    const disc = b * b - a * c;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    t0 = (-b - sq) / a;
    t1 = (-b + sq) / a;
  }
  // Clip to the cylinder's height band.
  const y0 = feet.y - origin.y;
  const y1 = y0 + height;
  if (Math.abs(dir.y) < 1e-9) {
    if (y0 > 0 || y1 < 0) return null;
  } else {
    const ta = y0 / dir.y;
    const tb = y1 / dir.y;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
  }
  t0 = Math.max(t0, 0);
  return t0 <= t1 ? t0 : null;
}

/** Linear interpolation of a position history at a (fractional) tick. */
export function positionAt(
  history: readonly { tick: number; pos: Vec3 }[],
  tick: number,
): Vec3 | null {
  if (history.length === 0) return null;
  if (tick <= history[0]!.tick) return history[0]!.pos;
  for (let i = 1; i < history.length; i++) {
    const b = history[i]!;
    if (tick <= b.tick) {
      const a = history[i - 1]!;
      const t = (tick - a.tick) / (b.tick - a.tick);
      return {
        x: a.pos.x + (b.pos.x - a.pos.x) * t,
        y: a.pos.y + (b.pos.y - a.pos.y) * t,
        z: a.pos.z + (b.pos.z - a.pos.z) * t,
      };
    }
  }
  return history[history.length - 1]!.pos;
}
