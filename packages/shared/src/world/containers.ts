import { FURNITURE } from '../content/furniture.ts';
import type { FurnitureDef } from '../content/furniture.ts';
import type { Vec3 } from '../util/math.ts';
import type { FurnitureInfo } from './building.ts';

/** Furthest apart two items in an open container sit, metres. */
const ITEM_SPACING = 0.28;
/** How far in front of the furniture an opened drawer or door holds its items. */
const PULL_OUT = 0.2;
/** How far below the top of the furniture the items sit. */
const BELOW_TOP = 0.3;

/**
 * Where item `index` of `count` shows in an opened container: in a row across
 * its `itemSpot`, or across the front just pulled out of it. The client draws items here and the server
 * uses the same spots for aiming at one to take it.
 */
export function containerItemSpot(f: FurnitureInfo, index: number, count: number): Vec3 {
  const b = f.box;
  const fwd = { x: -Math.sin(f.facing), z: -Math.cos(f.facing) };
  const side = { x: -fwd.z, z: fwd.x };
  const cx = (b.min.x + b.max.x) / 2;
  const cz = (b.min.z + b.max.z) / 2;
  // Half the depth along the facing direction.
  const halfDepth =
    Math.abs(fwd.x) * ((b.max.x - b.min.x) / 2) + Math.abs(fwd.z) * ((b.max.z - b.min.z) / 2);
  const width = Math.abs(side.x) * (b.max.x - b.min.x) + Math.abs(side.z) * (b.max.z - b.min.z);
  const spot = (FURNITURE[f.kind] as FurnitureDef).itemSpot;
  const rowWidth = spot ? spot.width : width;
  const spacing = Math.min(ITEM_SPACING, rowWidth / Math.max(1, count));
  const along = (index - (count - 1) / 2) * spacing;
  const out = spot ? spot.out : halfDepth + PULL_OUT;
  return {
    x: cx + fwd.x * out + side.x * along,
    y: spot ? b.min.y + spot.up : Math.max(b.min.y, b.max.y - BELOW_TOP),
    z: cz + fwd.z * out + side.z * along,
  };
}
