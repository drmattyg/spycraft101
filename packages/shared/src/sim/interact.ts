import { FURNITURE } from '../content/furniture.ts';
import { TUNING } from '../content/tuning.ts';
import type { Aabb } from '../world/collision.ts';
import {
  doorsOfRoom,
  roomAt,
  type Building,
  type DoorInfo,
  type FurnitureInfo,
} from '../world/building.ts';
import type { Vec3 } from '../util/math.ts';
import { forwardOf, type MoverState } from './movement.ts';

export type Target =
  | { kind: 'door'; door: DoorInfo }
  | { kind: 'furniture'; furniture: FurnitureInfo }
  | { kind: 'floorItem'; itemId: number }
  | { kind: 'bag'; bagId: number };

/**
 * The best-aimed piece of furniture of the given kinds in your room, within reach.
 * Standing on it (a rug) counts as aiming at it.
 */
export function findFurniture(
  b: Building,
  s: MoverState,
  kinds: readonly string[] | 'any',
): FurnitureInfo | null {
  const room = roomAt(s.pos);
  const spot = lookSpot(s);
  let best: FurnitureInfo | null = null;
  let bestScore = -Infinity;
  for (const f of b.furniture) {
    if (f.room !== room || (kinds !== 'any' && !kinds.includes(f.kind))) continue;
    const a = aimAt(s, f.box);
    if (spot && spotIn(spot, f.box)) {
      const score = 20 - spot.dist;
      if (score > bestScore) {
        best = f;
        bestScore = score;
      }
      continue;
    }
    const onIt = a.dist === 0;
    if (!onIt && (a.dist > TUNING.player.reach || !a.aimed)) continue;
    const score = onIt ? 10 : a.facing * 2 - a.dist;
    if (score > bestScore) {
      best = f;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Where your view meets the floor when you look down, within reach, or null.
 * Lets you pick a rug or an item at your feet by looking at it.
 */
export function lookSpot(s: MoverState): { x: number; z: number; dist: number } | null {
  const P = TUNING.player;
  if (s.pitch > -P.lookDownPitch) return null;
  const dist = P.eyeHeight / Math.tan(-s.pitch);
  if (dist > P.reach + 0.5) return null;
  const f = forwardOf(s.yaw);
  return { x: s.pos.x + f.x * dist, z: s.pos.z + f.z * dist, dist };
}

function spotIn(spot: { x: number; z: number }, box: Aabb): boolean {
  const m = 0.15;
  return (
    spot.x >= box.min.x - m &&
    spot.x <= box.max.x + m &&
    spot.z >= box.min.z - m &&
    spot.z <= box.max.z + m
  );
}

/** Horizontal distance from p to the box, and whether the box centre is within the aim cone. */
function aimAt(s: MoverState, box: Aabb): { dist: number; aimed: boolean; facing: number } {
  const f = forwardOf(s.yaw);
  const nx = Math.max(box.min.x, Math.min(s.pos.x, box.max.x));
  const nz = Math.max(box.min.z, Math.min(s.pos.z, box.max.z));
  const dist = Math.hypot(nx - s.pos.x, nz - s.pos.z);
  const cx = (box.min.x + box.max.x) / 2 - s.pos.x;
  const cz = (box.min.z + box.max.z) / 2 - s.pos.z;
  const cl = Math.hypot(cx, cz);
  const facing = cl < 1e-6 ? 1 : (cx * f.x + cz * f.z) / cl;
  return { dist, aimed: facing >= TUNING.player.aimCone, facing };
}

/** The door a player at this state would use: in their room, within reach, roughly in front. */
export function findDoorInReach(b: Building, s: MoverState): DoorInfo | null {
  const t = findTarget(b, s, [], { doorsOnly: true });
  return t?.kind === 'door' ? t.door : null;
}

/**
 * What E would act on: the best-aimed door, container or floor item within reach.
 * Same code on client (for the prompt) and server (to decide).
 */
export function findTarget(
  b: Building,
  s: MoverState,
  floorItems: readonly { id: number; pos: Vec3 }[],
  opts: { doorsOnly?: boolean; bags?: readonly { id: number; pos: Vec3 }[] } = {},
): Target | null {
  const room = roomAt(s.pos);
  const reach = TUNING.player.reach;
  let best: Target | null = null;
  let bestScore = -Infinity;
  const spot = lookSpot(s);
  const consider = (t: Target, box: Aabb) => {
    if (box.max.y < s.pos.y - 0.5 || box.min.y > s.pos.y + TUNING.player.height + 0.3) return;
    // Looking down at something low on the floor beats anything else.
    if (spot && t.kind !== 'door' && box.min.y < s.pos.y + 0.5 && spotIn(spot, box)) {
      const score = 10 - spot.dist;
      if (score > bestScore) {
        best = t;
        bestScore = score;
      }
      return;
    }
    const a = aimAt(s, box);
    if (a.dist > reach || !a.aimed) return;
    // Prefer what you look at most directly, then what is closest.
    const score = a.facing * 2 - a.dist;
    if (score > bestScore) {
      best = t;
      bestScore = score;
    }
  };
  for (const d of doorsOfRoom(b, room)) consider({ kind: 'door', door: d }, d.box);
  if (opts.doorsOnly) return best;
  for (const f of b.furniture) {
    const def: { container: unknown; usable?: true } = FURNITURE[f.kind];
    if (f.room !== room || !(def.container || def.usable)) continue;
    consider({ kind: 'furniture', furniture: f }, f.box);
  }
  for (const it of floorItems) {
    const r = 0.25;
    consider(
      { kind: 'floorItem', itemId: it.id },
      {
        min: { x: it.pos.x - r, y: it.pos.y, z: it.pos.z - r },
        max: { x: it.pos.x + r, y: it.pos.y + 0.3, z: it.pos.z + r },
      },
    );
  }
  for (const bag of opts.bags ?? []) {
    const r = 0.35;
    consider(
      { kind: 'bag', bagId: bag.id },
      {
        min: { x: bag.pos.x - r, y: bag.pos.y, z: bag.pos.z - r },
        max: { x: bag.pos.x + r, y: bag.pos.y + 0.4, z: bag.pos.z + r },
      },
    );
  }
  return best;
}
