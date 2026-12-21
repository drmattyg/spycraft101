import { FURNITURE } from '../content/furniture.ts';
import { ITEMS, ITEM_SPAWNS, MCGUFFINS, type Item, type ItemKind } from '../content/items.ts';
import { TUNING } from '../content/tuning.ts';
import { Rng } from '../util/rng.ts';
import type { Vec3 } from '../util/math.ts';
import type { Building } from '../world/building.ts';

export interface FloorItem {
  item: Item;
  pos: Vec3;
  room: number;
}

export interface ItemLayout {
  /** Furniture id -> hidden contents. */
  containers: Map<number, Item[]>;
  floor: FloorItem[];
  /** Door ids that start locked. */
  lockedDoors: number[];
  nextItemId: number;
}

export function makeItem(id: number, kind: ItemKind): Item {
  const uses = (ITEMS[kind] as { uses?: number }).uses;
  return uses === undefined ? { id, kind } : { id, kind, uses };
}

/**
 * Where items start. Uses its own secret seed, never sent to clients, so knowing
 * the building seed does not reveal where anything is hidden.
 */
export function placeItems(b: Building, secretSeed: number): ItemLayout {
  const rng = new Rng(secretSeed);
  const containers = new Map<number, Item[]>();
  const floor: FloorItem[] = [];
  const spawnRooms = new Set(
    b.spawns.map((s) => b.rooms.find((r) => pointInRoom(r.bounds, s))?.index),
  );
  const hiding = b.furniture.filter((f) => FURNITURE[f.kind].container);
  let nextItemId = 1;
  for (const { kind, count } of ITEM_SPAWNS) {
    for (let i = 0; i < count; i++) {
      const item = makeItem(nextItemId++, kind);
      // A lockpick locked in a safe would be no use to anyone.
      const spots =
        kind === 'lockpick' ? hiding.filter((f) => FURNITURE[f.kind].container !== 'safe') : hiding;
      if (spots.length && rng.chance(TUNING.items.containerChance)) {
        const f = rng.pick(spots);
        containers.set(f.id, [...(containers.get(f.id) ?? []), item]);
        continue;
      }
      // On the floor of a random room away from the spawns, clear of furniture.
      const rooms = b.rooms.filter((r) => !spawnRooms.has(r.index));
      const r = rng.pick(rooms);
      floor.push({ item, pos: floorSpot(rng, r.bounds), room: r.index });
    }
  }
  // The mcguffins: four different rooms, never on a floor anyone spawns on.
  const spawnFloors = new Set(b.rooms.filter((r) => spawnRooms.has(r.index)).map((r) => r.floor));
  const candidates = b.rooms.filter((r) => !spawnFloors.has(r.floor));
  for (const kind of MCGUFFINS) {
    const r = candidates.splice(rng.int(candidates.length), 1)[0];
    if (!r) break;
    const item = makeItem(nextItemId++, kind);
    const spots = hiding.filter((f) => f.room === r.index);
    if (spots.length) {
      const f = rng.pick(spots);
      containers.set(f.id, [...(containers.get(f.id) ?? []), item]);
    } else {
      floor.push({ item, pos: floorSpot(rng, r.bounds), room: r.index });
    }
  }
  // Never lock a spawn room's doors at the start.
  const lockedDoors = b.doors
    .filter(
      (d) =>
        rng.chance(TUNING.items.initiallyLockedChance) &&
        !spawnRooms.has(d.a) &&
        !spawnRooms.has(d.b),
    )
    .map((d) => d.id);
  return { containers, floor, lockedDoors, nextItemId };
}

/** A random spot on a room's floor, clear of the wall furniture. */
function floorSpot(rng: Rng, bounds: { min: Vec3; max: Vec3 }): Vec3 {
  const m = 1.5;
  return {
    x: bounds.min.x + m + rng.next() * (bounds.max.x - bounds.min.x - 2 * m),
    y: bounds.min.y,
    z: bounds.min.z + m + rng.next() * (bounds.max.z - bounds.min.z - 2 * m),
  };
}

function pointInRoom(bounds: { min: Vec3; max: Vec3 }, p: Vec3): boolean {
  return (
    p.x >= bounds.min.x &&
    p.x <= bounds.max.x &&
    p.z >= bounds.min.z &&
    p.z <= bounds.max.z &&
    Math.abs(p.y - bounds.min.y) < 0.5
  );
}
