import { FURNITURE, type FurnitureKind } from '../content/furniture.ts';
import { TUNING } from '../content/tuning.ts';
import { Rng } from '../util/rng.ts';
import type { Vec3 } from '../util/math.ts';
import { aabb, BoxCollisionWorld, pointInAabb, type Aabb } from './collision.ts';

const B = TUNING.building;
const NX = B.gridX;
const NZ = B.gridZ;
const S = B.roomSize;
const T = B.wallThickness;
const SLAB = B.slabThickness;
/** Distance between room origins horizontally. */
export const ROOM_PITCH = S + T;
/** Distance between floor levels. */
export const FLOOR_PITCH = B.roomHeight + SLAB;
/** Outer size of the building along x (width) and z (depth). */
export const BUILDING_WIDTH = NX * S + (NX + 1) * T;
export const BUILDING_DEPTH = NZ * S + (NZ + 1) * T;
/** Height of the roof surface. */
export const ROOF_Y = B.floors * FLOOR_PITCH;
/** Index used for the roof wherever a room index is expected. */
export const ROOF_INDEX = NX * NZ * B.floors;

export interface RoomInfo {
  index: number;
  ix: number;
  iz: number;
  floor: number;
  /** Interior bounds. */
  bounds: Aabb;
  hasExtinguisher: boolean;
}

export interface DoorInfo {
  id: number;
  /** Room indices on either side; a < b. */
  a: number;
  b: number;
  /** World axis the wall runs along. */
  along: 'x' | 'z';
  /** The doorway gap, full wall thickness. Solid while the door is closed. */
  box: Aabb;
}

export interface LadderInfo {
  /** Room the ladder stands in. */
  from: number;
  /** Room above, or ROOF_INDEX. */
  to: number;
  /** Climbable volume. */
  volume: Aabb;
  /** Hole in the ceiling above. */
  hatch: Aabb;
  /** Which wall the rungs are on: the outward direction from the ladder. */
  wallSide: 'x-' | 'x+' | 'z-' | 'z+';
}

export interface FurnitureInfo {
  id: number;
  kind: FurnitureKind;
  room: number;
  box: Aabb;
  /** Yaw the front faces. */
  facing: number;
}

export interface SolidPiece {
  box: Aabb;
  /** Room that draws this piece (ROOF_INDEX for the roof). */
  room: number;
  /** 'cover' is a pillar or short wall inside a room to hide behind. */
  kind: 'wall' | 'floor' | 'ceiling' | 'parapet' | 'cover';
}

export interface Building {
  seed: number;
  rooms: RoomInfo[];
  doors: DoorInfo[];
  ladders: LadderInfo[];
  furniture: FurnitureInfo[];
  solids: SolidPiece[];
  spawns: Vec3[];
  /** Landing pad on the roof. Standing on it with every mcguffin wins. */
  helipad: Aabb;
}

export function roomIndex(ix: number, iz: number, floor: number): number {
  return floor * NX * NZ + iz * NX + ix;
}

export function roomOrigin(ix: number, iz: number, floor: number): Vec3 {
  return { x: T + ix * ROOM_PITCH, y: floor * FLOOR_PITCH, z: T + iz * ROOM_PITCH };
}

/** Room index containing a position (feet), ROOF_INDEX on the roof, or -1 outside. */
export function roomAt(p: Vec3): number {
  if (p.x < 0 || p.z < 0 || p.x > BUILDING_WIDTH || p.z > BUILDING_DEPTH) return -1;
  if (p.y >= ROOF_Y - 0.01) return ROOF_INDEX;
  const floor = Math.max(0, Math.floor((p.y + SLAB) / FLOOR_PITCH));
  const ix = Math.min(NX - 1, Math.floor((p.x - T / 2) / ROOM_PITCH));
  const iz = Math.min(NZ - 1, Math.floor((p.z - T / 2) / ROOM_PITCH));
  return roomIndex(Math.max(0, ix), Math.max(0, iz), Math.min(B.floors - 1, floor));
}

/** Rectangles (in x/z) covering `outer` minus `holes`. Holes must lie inside and not overlap. */
function rectMinusHoles(
  outer: [number, number, number, number],
  holes: [number, number, number, number][],
): [number, number, number, number][] {
  let rects = [outer];
  for (const [hx0, hz0, hx1, hz1] of holes) {
    const next: [number, number, number, number][] = [];
    for (const r of rects) {
      const [x0, z0, x1, z1] = r;
      if (hx1 <= x0 || hx0 >= x1 || hz1 <= z0 || hz0 >= z1) {
        next.push(r);
        continue;
      }
      const cx0 = Math.max(x0, hx0);
      const cx1 = Math.min(x1, hx1);
      if (z0 < hz0) next.push([x0, z0, x1, hz0]);
      if (hz1 < z1) next.push([x0, hz1, x1, z1]);
      const mz0 = Math.max(z0, hz0);
      const mz1 = Math.min(z1, hz1);
      if (x0 < cx0) next.push([x0, mz0, cx0, mz1]);
      if (cx1 < x1) next.push([cx1, mz0, x1, mz1]);
    }
    rects = next;
  }
  return rects;
}

type Corner = 0 | 1 | 2 | 3; // bit 0: +x side, bit 1: +z side

function hatchRect(ix: number, iz: number, corner: Corner): [number, number, number, number] {
  const o = roomOrigin(ix, iz, 0);
  const hs = B.hatchSize;
  const inset = B.hatchInset;
  const x0 = corner & 1 ? o.x + S - inset - hs : o.x + inset;
  const z0 = corner & 2 ? o.z + S - inset - hs : o.z + inset;
  return [x0, z0, x0 + hs, z0 + hs];
}

/**
 * Builds the whole 3x3x3 building from a seed. Pure and deterministic, so the
 * server and both clients produce the identical layout from the seed alone.
 */
export function generateBuilding(seed: number): Building {
  const rng = new Rng(seed);
  const rooms: RoomInfo[] = [];
  for (let f = 0; f < B.floors; f++) {
    for (let iz = 0; iz < NZ; iz++) {
      for (let ix = 0; ix < NX; ix++) {
        const o = roomOrigin(ix, iz, f);
        rooms.push({
          index: roomIndex(ix, iz, f),
          ix,
          iz,
          floor: f,
          bounds: aabb(o.x, o.y, o.z, o.x + S, o.y + B.roomHeight, o.z + S),
          hasExtinguisher: false,
        });
      }
    }
  }

  // ---- Doors: random spanning tree per floor, plus extras ----
  const doorKeys = new Set<string>();
  const key = (a: number, b: number) => `${Math.min(a, b)}-${Math.max(a, b)}`;
  for (let f = 0; f < B.floors; f++) {
    const edges: [number, number][] = [];
    for (let iz = 0; iz < NZ; iz++) {
      for (let ix = 0; ix < NX; ix++) {
        if (ix + 1 < NX) edges.push([roomIndex(ix, iz, f), roomIndex(ix + 1, iz, f)]);
        if (iz + 1 < NZ) edges.push([roomIndex(ix, iz, f), roomIndex(ix, iz + 1, f)]);
      }
    }
    // Randomised Kruskal.
    for (let i = edges.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [edges[i], edges[j]] = [edges[j]!, edges[i]!];
    }
    const parent = new Map<number, number>();
    const find = (x: number): number => {
      while (parent.has(x) && parent.get(x) !== x) x = parent.get(x)!;
      return x;
    };
    for (const [a, b] of edges) {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) {
        parent.set(ra, rb);
        doorKeys.add(key(a, b));
      } else if (rng.chance(B.extraDoorChance)) {
        doorKeys.add(key(a, b));
      }
    }
  }

  // ---- Ladders: a few per floor boundary, plus one to the roof ----
  const hatchUp = new Map<number, Corner>(); // room index -> corner of its ceiling hatch
  const holeDown = new Map<number, Corner>(); // room index -> corner of its floor hole
  const ladders: LadderInfo[] = [];
  const addLadder = (from: RoomInfo, to: number) => {
    const avoid = holeDown.get(from.index);
    const corners = ([0, 1, 2, 3] as Corner[]).filter((c) => c !== avoid);
    const corner = rng.pick(corners);
    hatchUp.set(from.index, corner);
    if (to !== ROOF_INDEX) holeDown.set(to, corner);
    const [x0, z0, x1, z1] = hatchRect(from.ix, from.iz, corner);
    const y0 = from.bounds.min.y;
    const ceilTop = y0 + FLOOR_PITCH;
    ladders.push({
      from: from.index,
      to,
      volume: aabb(x0, y0, z0, x1, ceilTop + B.ladderTopClearance, z1),
      hatch: aabb(x0, y0 + B.roomHeight, z0, x1, ceilTop, z1),
      wallSide: corner & 1 ? 'x+' : 'x-',
    });
  };
  for (let f = 0; f < B.floors - 1; f++) {
    const count = B.verticalLinksMin + rng.int(B.verticalLinksMax - B.verticalLinksMin + 1);
    const candidates = rooms.filter((r) => r.floor === f);
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
    }
    for (const r of candidates.slice(0, count)) {
      addLadder(r, roomIndex(r.ix, r.iz, f + 1));
    }
  }
  const topRooms = rooms.filter((r) => r.floor === B.floors - 1);
  addLadder(rng.pick(topRooms), ROOF_INDEX);

  // ---- Solids: walls with door gaps, floors and ceilings with hatches ----
  const solids: SolidPiece[] = [];
  const doors: DoorInfo[] = [];
  const half = T / 2;
  const H = B.roomHeight;
  const dw = B.doorWidth / 2;

  for (const r of rooms) {
    const { ix, iz } = r;
    const o = r.bounds.min;
    const y0 = o.y - SLAB / 2;
    const y1 = o.y + H + SLAB / 2;
    // Thickness this room owns on each side: all of it on the outside, half on shared walls.
    const tW = ix === 0 ? T : half;
    const tE = ix === NX - 1 ? T : half;
    const tN = iz === 0 ? T : half;
    const tS = iz === NZ - 1 ? T : half;

    const sides = [
      {
        along: 'x' as const,
        z0: o.z - tN,
        z1: o.z,
        nb: iz > 0 ? roomIndex(ix, iz - 1, r.floor) : -1,
      },
      {
        along: 'x' as const,
        z0: o.z + S,
        z1: o.z + S + tS,
        nb: iz < NZ - 1 ? roomIndex(ix, iz + 1, r.floor) : -1,
      },
      {
        along: 'z' as const,
        x0: o.x - tW,
        x1: o.x,
        nb: ix > 0 ? roomIndex(ix - 1, iz, r.floor) : -1,
      },
      {
        along: 'z' as const,
        x0: o.x + S,
        x1: o.x + S + tE,
        nb: ix < NX - 1 ? roomIndex(ix + 1, iz, r.floor) : -1,
      },
    ];
    for (const side of sides) {
      const hasDoor = side.nb >= 0 && doorKeys.has(key(r.index, side.nb));
      // Wall spans the room plus this room's share of the corner columns.
      const s0 = side.along === 'x' ? o.x - tW : o.z;
      const s1 = side.along === 'x' ? o.x + S + tE : o.z + S;
      const c = side.along === 'x' ? o.x + S / 2 : o.z + S / 2;
      const piece = (a0: number, a1: number, ya: number, yb: number) => {
        const box =
          side.along === 'x'
            ? aabb(a0, ya, side.z0!, a1, yb, side.z1!)
            : aabb(side.x0!, ya, a0, side.x1!, yb, a1);
        solids.push({ box, room: r.index, kind: 'wall' });
      };
      if (!hasDoor) {
        piece(s0, s1, y0, y1);
        continue;
      }
      piece(s0, c - dw, y0, y1);
      piece(c + dw, s1, y0, y1);
      piece(c - dw, c + dw, o.y + B.doorHeight, y1);
      if (r.index < side.nb) {
        const gap =
          side.along === 'x'
            ? aabb(c - dw, o.y, o.z + S, c + dw, o.y + B.doorHeight, o.z + S + T)
            : aabb(o.x + S, o.y, c - dw, o.x + S + T, o.y + B.doorHeight, c + dw);
        doors.push({ id: doors.length, a: r.index, b: side.nb, along: side.along, box: gap });
      }
    }

    // Floor (top half of the slab below; whole slab on the ground floor).
    const floorHoles = holeDown.has(r.index) ? [hatchRect(ix, iz, holeDown.get(r.index)!)] : [];
    const fy0 = r.floor === 0 ? o.y - SLAB : o.y - SLAB / 2;
    for (const [x0, z0, x1, z1] of rectMinusHoles([o.x, o.z, o.x + S, o.z + S], floorHoles)) {
      solids.push({ box: aabb(x0, fy0, z0, x1, o.y, z1), room: r.index, kind: 'floor' });
    }
    // Ceiling (bottom half of the slab above).
    const ceilHoles = hatchUp.has(r.index) ? [hatchRect(ix, iz, hatchUp.get(r.index)!)] : [];
    for (const [x0, z0, x1, z1] of rectMinusHoles([o.x, o.z, o.x + S, o.z + S], ceilHoles)) {
      solids.push({
        box: aabb(x0, o.y + H, z0, x1, o.y + H + SLAB / 2, z1),
        room: r.index,
        kind: 'ceiling',
      });
    }
  }

  // ---- Roof: surface over the whole footprint, parapet round the edge ----
  const roofLadder = ladders.find((l) => l.to === ROOF_INDEX)!;
  const rh = roofLadder.hatch;
  for (const [x0, z0, x1, z1] of rectMinusHoles(
    [0, 0, BUILDING_WIDTH, BUILDING_DEPTH],
    [[rh.min.x, rh.min.z, rh.max.x, rh.max.z]],
  )) {
    solids.push({
      box: aabb(x0, ROOF_Y - SLAB / 2, z0, x1, ROOF_Y, z1),
      room: ROOF_INDEX,
      kind: 'floor',
    });
  }
  const W = BUILDING_WIDTH;
  const D = BUILDING_DEPTH;
  const py = ROOF_Y + B.parapetHeight;
  for (const box of [
    aabb(0, ROOF_Y, 0, W, py, T),
    aabb(0, ROOF_Y, D - T, W, py, D),
    aabb(0, ROOF_Y, T, T, py, D - T),
    aabb(W - T, ROOF_Y, T, W, py, D - T),
  ]) {
    solids.push({ box, room: ROOF_INDEX, kind: 'parapet' });
  }

  // ---- Furniture ----
  const furniture: FurnitureInfo[] = [];
  for (const r of rooms) {
    const o = r.bounds.min;
    const holes: Aabb[] = [];
    for (const c of [hatchUp.get(r.index), holeDown.get(r.index)]) {
      if (c === undefined) continue;
      const [x0, z0, x1, z1] = hatchRect(r.ix, r.iz, c);
      holes.push(aabb(x0, -Infinity, z0, x1, Infinity, z1));
    }
    // Wall slots: two per wall, either side of the centre where doors go.
    interface Slot {
      /** Point on the wall surface at floor level. */
      at: Vec3;
      /** Direction into the room. */
      facing: number;
      along: 'x' | 'z';
      inward: Vec3;
    }
    const off = B.furnitureSlotOffset;
    const cx = o.x + S / 2;
    const cz = o.z + S / 2;
    let slots: Slot[] = [];
    for (const sgn of [-1, 1]) {
      slots.push({
        at: { x: cx + sgn * off, y: o.y, z: o.z },
        facing: Math.PI,
        along: 'x',
        inward: { x: 0, y: 0, z: 1 },
      });
      slots.push({
        at: { x: cx + sgn * off, y: o.y, z: o.z + S },
        facing: 0,
        along: 'x',
        inward: { x: 0, y: 0, z: -1 },
      });
      slots.push({
        at: { x: o.x, y: o.y, z: cz + sgn * off },
        facing: -Math.PI / 2,
        along: 'z',
        inward: { x: 1, y: 0, z: 0 },
      });
      slots.push({
        at: { x: o.x + S, y: o.y, z: cz + sgn * off },
        facing: Math.PI / 2,
        along: 'z',
        inward: { x: -1, y: 0, z: 0 },
      });
    }
    for (let i = slots.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [slots[i], slots[j]] = [slots[j]!, slots[i]!];
    }
    const boxFor = (slot: Slot, kind: FurnitureKind): Aabb => {
      const d = FURNITURE[kind];
      const hw = d.size.w / 2;
      const yb = o.y + d.elevation;
      const p0 = slot.at;
      const p1 = { x: p0.x + slot.inward.x * d.size.d, z: p0.z + slot.inward.z * d.size.d };
      const xs =
        slot.along === 'x' ? [p0.x - hw, p0.x + hw] : [Math.min(p0.x, p1.x), Math.max(p0.x, p1.x)];
      const zs =
        slot.along === 'z' ? [p0.z - hw, p0.z + hw] : [Math.min(p0.z, p1.z), Math.max(p0.z, p1.z)];
      return aabb(xs[0]!, yb, zs[0]!, xs[1]!, yb + d.size.h, zs[1]!);
    };
    const clearOfHoles = (b: Aabb) =>
      !holes.some(
        (h) => b.min.x < h.max.x && b.max.x > h.min.x && b.min.z < h.max.z && b.max.z > h.min.z,
      );
    slots = slots.filter((s) => clearOfHoles(boxFor(s, 'drawers')));

    const ext = slots.pop();
    const kinds: FurnitureKind[] = (['drawers', 'tv', 'painting', 'outlet'] as const).filter((k) =>
      rng.chance(FURNITURE[k].chance),
    );
    // Every room gets one more container to search (Matt, 2026-12-26).
    kinds.push(rng.chance(0.5) ? 'drawers' : 'tv');
    for (const kind of kinds) {
      const slot = slots.shift();
      if (!slot) break;
      furniture.push({
        id: furniture.length,
        kind,
        room: r.index,
        box: boxFor(slot, kind),
        facing: slot.facing,
      });
    }
    // A fire extinguisher on the wall of every room; its slot is set aside first.
    if (ext) {
      furniture.push({
        id: furniture.length,
        kind: 'extinguisher',
        room: r.index,
        box: boxFor(ext, 'extinguisher'),
        facing: ext.facing,
      });
      r.hasExtinguisher = true;
    }
    if (rng.chance(FURNITURE.rug.chance)) {
      const d = FURNITURE.rug.size;
      const turned = rng.chance(0.5);
      const hw = (turned ? d.d : d.w) / 2;
      const hd = (turned ? d.w : d.d) / 2;
      const box = aabb(cx - hw, o.y, cz - hd, cx + hw, o.y + d.h, cz + hd);
      if (clearOfHoles(box)) {
        furniture.push({ id: furniture.length, kind: 'rug', room: r.index, box, facing: 0 });
      }
    }

    // Cover in some rooms: pillars or short walls on the diagonals between the
    // centre and the corners, clear of the rug, the doorways' straight lines and the hatches.
    const cv = B.cover;
    const q = S * cv.quadrant;
    const diag = rng.chance(0.5) ? 1 : -1;
    const spots = [
      { x: cx - q, z: cz - q * diag },
      { x: cx + q, z: cz + q * diag },
    ];
    const roll = rng.next();
    const top = o.y + B.roomHeight;
    if (roll < cv.pillarChance) {
      const h = cv.pillarSize / 2;
      for (const p of spots.slice(0, 1 + rng.int(2))) {
        solids.push({
          box: aabb(p.x - h, o.y, p.z - h, p.x + h, top, p.z + h),
          room: r.index,
          kind: 'cover',
        });
      }
    } else if (roll < cv.pillarChance + cv.wallChance) {
      const hl = cv.wallLength / 2;
      const ht = cv.wallThickness / 2;
      for (const p of spots) {
        const alongX = rng.chance(0.5);
        const box = alongX
          ? aabb(p.x - hl, o.y, p.z - ht, p.x + hl, o.y + cv.wallHeight, p.z + ht)
          : aabb(p.x - ht, o.y, p.z - hl, p.x + ht, o.y + cv.wallHeight, p.z + hl);
        solids.push({ box, room: r.index, kind: 'cover' });
      }
    }
  }

  // One spawn per ground-floor room, in the room centres. The first two are
  // opposite corners, then the other corners, then the rest, so a small game spreads out.
  const corners = [
    roomIndex(0, 0, 0),
    roomIndex(NX - 1, NZ - 1, 0),
    roomIndex(NX - 1, 0, 0),
    roomIndex(0, NZ - 1, 0),
  ];
  const order = [...new Set(corners)];
  for (const r of rooms) if (r.floor === 0 && !order.includes(r.index)) order.push(r.index);
  const spawnRooms = order.map((i) => rooms[i]!);
  const spawns = spawnRooms.map((r) => ({
    x: (r.bounds.min.x + r.bounds.max.x) / 2,
    y: r.bounds.min.y,
    z: (r.bounds.min.z + r.bounds.max.z) / 2,
  }));

  // Helipad: the roof quadrant farthest from the roof hatch.
  const hc = { x: (rh.min.x + rh.max.x) / 2, z: (rh.min.z + rh.max.z) / 2 };
  const quads = [0.25, 0.75].flatMap((fx) =>
    [0.25, 0.75].map((fz) => ({ x: fx * BUILDING_WIDTH, z: fz * BUILDING_DEPTH })),
  );
  const far = quads.reduce((a, q) =>
    Math.hypot(q.x - hc.x, q.z - hc.z) > Math.hypot(a.x - hc.x, a.z - hc.z) ? q : a,
  );
  const hp = TUNING.win.helipadSize / 2;
  const helipad = aabb(far.x - hp, ROOF_Y - 0.05, far.z - hp, far.x + hp, ROOF_Y + 3, far.z + hp);

  return { seed, rooms, doors, ladders, furniture, solids, spawns, helipad };
}

/** Collision for a building. Closed doors are dynamic solids keyed `door:<id>`. */
export function buildingCollision(b: Building): BoxCollisionWorld {
  const boxes = b.solids.map((s) => s.box);
  for (const f of b.furniture) if (FURNITURE[f.kind].solid) boxes.push(f.box);
  const world = new BoxCollisionWorld(boxes);
  for (const d of b.doors) world.setDynamic(`door:${d.id}`, d.box);
  return world;
}

export function setDoorSolid(world: BoxCollisionWorld, door: DoorInfo, open: boolean): void {
  world.setDynamic(`door:${door.id}`, open ? null : door.box);
}

/** Ladder volume containing the point, if any. */
export function ladderAt(b: Building, p: Vec3): LadderInfo | undefined {
  return b.ladders.find((l) => pointInAabb(p, l.volume));
}

/** Rooms reachable from `start` through doors (assumed open) and ladders. Used by tests. */
export function reachableRooms(b: Building, start: number): Set<number> {
  const adj = new Map<number, number[]>();
  const link = (x: number, y: number) => {
    adj.set(x, [...(adj.get(x) ?? []), y]);
    adj.set(y, [...(adj.get(y) ?? []), x]);
  };
  for (const d of b.doors) link(d.a, d.b);
  for (const l of b.ladders) link(l.from, l.to);
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const x = queue.shift()!;
    for (const y of adj.get(x) ?? []) {
      if (!seen.has(y)) {
        seen.add(y);
        queue.push(y);
      }
    }
  }
  return seen;
}

/** Doors in the walls of a room. */
export function doorsOfRoom(b: Building, room: number): DoorInfo[] {
  return b.doors.filter((d) => d.a === room || d.b === room);
}
