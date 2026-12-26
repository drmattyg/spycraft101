import * as THREE from 'three';
import { ROOF_INDEX, type Aabb, type Building, type RoomInfo } from '@spycraft/shared';
import { bakedMaterial, LitMeshBuilder, type LightFn } from './lit-mesh.ts';
import { texture, type TextureName } from './textures.ts';
import { roomThemes, WALLPAPER, wallpaperTexture } from './themes.ts';

/** Floor covering of each storey; walls get each room's theme wallpaper (themes.ts). */
const STOREYS: { floor: TextureName; floorTile: number }[] = [
  { floor: 'floor0', floorTile: 2 },
  { floor: 'floor1', floorTile: 2 },
  { floor: 'floor2', floorTile: 1 },
];

/** Lighting tuning for the baked ceiling lamp in every room. */
export const ROOM_LIGHT = {
  ambient: [0.22, 0.23, 0.3] as const,
  lamp: [1.05, 0.95, 0.8] as const,
  /** Distance at which the lamp's contribution halves. */
  reach: 4,
  /** Share of lamp light that reaches surfaces facing away (bounce). */
  wrap: 0.35,
  /** Corner darkening strength and distance. */
  aoStrength: 0.5,
  aoReach: 0.9,
  lampSize: 0.9,
  /** Skirting board height and how far trim stands out from the wall. */
  skirting: 0.14,
  trimDepth: 0.03,
  casingWidth: 0.1,
  /** Light used for moving pieces (doors, ladders) that can't be baked exactly. */
  flat: 0.85,
};

const SUN = { dir: new THREE.Vector3(0.45, 1, 0.3).normalize(), ambient: 0.55, strength: 0.65 };

const materials = new Map<TextureName | THREE.Texture, THREE.Material>();
export function texturedMaterial(name: TextureName | THREE.Texture): THREE.Material {
  let m = materials.get(name);
  if (!m) {
    // Room light pools stay smooth: snapped to bands they look like stains.
    m = bakedMaterial(typeof name === 'string' ? texture(name) : name, 0xffffff, false);
    materials.set(name, m);
  }
  return m;
}

/** The lamp under the middle of a room's ceiling. */
function lampPos(r: RoomInfo): THREE.Vector3 {
  const b = r.bounds;
  return new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y - 0.2, (b.min.z + b.max.z) / 2);
}

/**
 * Lighting is worked out in display brightness, as the N64 did, then converted to the linear
 * values the renderer expects. Without this, gradients wash out on screen.
 */
export function toLinear(v: number): number {
  return Math.max(0, v) ** 2.2;
}

export function roomLight(r: RoomInfo): LightFn {
  const L = ROOM_LIGHT;
  const lamp = lampPos(r);
  const b = r.bounds;
  const ao = (d: number) => Math.max(0, 1 - Math.max(0, d) / L.aoReach);
  return (px, py, pz, nx, ny, nz) => {
    const lx = lamp.x - px;
    const ly = lamp.y - py;
    const lz = lamp.z - pz;
    const d = Math.hypot(lx, ly, lz) || 1;
    const ndotl = (nx * lx + ny * ly + nz * lz) / d;
    const fall = 1 / (1 + (d / L.reach) ** 2);
    const k = (L.wrap + (1 - L.wrap) * Math.max(0, ndotl)) * fall * 2;
    const dx = Math.min(px - b.min.x, b.max.x - px);
    const dy = Math.min(py - b.min.y, b.max.y - py);
    const dz = Math.min(pz - b.min.z, b.max.z - pz);
    const occl =
      1 - L.aoStrength * Math.min(1, ao(dx) * ao(dy) + ao(dx) * ao(dz) + ao(dy) * ao(dz));
    return [
      toLinear((L.ambient[0] + L.lamp[0] * k) * occl),
      toLinear((L.ambient[1] + L.lamp[1] * k) * occl),
      toLinear((L.ambient[2] + L.lamp[2] * k) * occl),
    ];
  };
}

export const sunLight: LightFn = (_px, _py, _pz, nx, ny, nz) => {
  const k = toLinear(
    SUN.ambient + SUN.strength * Math.max(0, nx * SUN.dir.x + ny * SUN.dir.y + nz * SUN.dir.z),
  );
  return [k, k, k * 1.05];
};

export const flatLight = (level = ROOM_LIGHT.flat): LightFn => {
  const k = toLinear(level);
  return () => [k, k, k];
};

/** Shared builder for several textures that end up in one group. */
export class MeshSet {
  private builders = new Map<TextureName | THREE.Texture, LitMeshBuilder>();
  get(name: TextureName | THREE.Texture): LitMeshBuilder {
    let b = this.builders.get(name);
    if (!b) {
      b = new LitMeshBuilder();
      this.builders.set(name, b);
    }
    return b;
  }
  addTo(group: THREE.Object3D): void {
    for (const [name, b] of this.builders) if (!b.empty) group.add(b.build(texturedMaterial(name)));
  }
}

/** Skirting board along the room-facing side of a wall piece that reaches the floor. */
function addSkirting(set: MeshSet, r: RoomInfo, w: Aabb): void {
  const rb = r.bounds;
  if (w.min.y > rb.min.y + 0.01) return;
  const t = ROOM_LIGHT.trimDepth;
  const y0 = rb.min.y;
  const y1 = rb.min.y + ROOM_LIGHT.skirting;
  const x0 = Math.max(w.min.x, rb.min.x);
  const x1 = Math.min(w.max.x, rb.max.x);
  const z0 = Math.max(w.min.z, rb.min.z);
  const z1 = Math.min(w.max.z, rb.max.z);
  let box: Aabb | null = null;
  if (Math.abs(w.max.x - rb.min.x) < 0.01 && z1 > z0)
    box = { min: { x: rb.min.x, y: y0, z: z0 }, max: { x: rb.min.x + t, y: y1, z: z1 } };
  else if (Math.abs(w.min.x - rb.max.x) < 0.01 && z1 > z0)
    box = { min: { x: rb.max.x - t, y: y0, z: z0 }, max: { x: rb.max.x, y: y1, z: z1 } };
  else if (Math.abs(w.max.z - rb.min.z) < 0.01 && x1 > x0)
    box = { min: { x: x0, y: y0, z: rb.min.z }, max: { x: x1, y: y1, z: rb.min.z + t } };
  else if (Math.abs(w.min.z - rb.max.z) < 0.01 && x1 > x0)
    box = { min: { x: x0, y: y0, z: rb.max.z - t }, max: { x: x1, y: y1, z: rb.max.z } };
  if (box) set.get('trim').addBox(box, roomLight(r), { tile: 0.5, segment: 1 });
}

/** Door frame on one room's side of a doorway: two posts and a lintel. */
function addCasing(set: MeshSet, r: RoomInfo, gap: Aabb, along: 'x' | 'z'): void {
  const rb = r.bounds;
  const t = ROOM_LIGHT.trimDepth;
  const cw = ROOM_LIGHT.casingWidth;
  const light = roomLight(r);
  const top = gap.max.y;
  // Which face of the wall faces this room, and the span of the doorway along the wall.
  const add = (a0: number, a1: number, y0: number, y1: number) => {
    let box: Aabb;
    if (along === 'x') {
      const inside = gap.max.z <= rb.min.z + 0.01 ? rb.min.z : rb.max.z - t;
      box = { min: { x: a0, y: y0, z: inside }, max: { x: a1, y: y1, z: inside + t } };
    } else {
      const inside = gap.max.x <= rb.min.x + 0.01 ? rb.min.x : rb.max.x - t;
      box = { min: { x: inside, y: y0, z: a0 }, max: { x: inside + t, y: y1, z: a1 } };
    }
    set.get('trim').addBox(box, light, { tile: 0.5, segment: 1 });
  };
  const s0 = along === 'x' ? gap.min.x : gap.min.z;
  const s1 = along === 'x' ? gap.max.x : gap.max.z;
  add(s0 - cw, s0, gap.min.y, top + cw);
  add(s1, s1 + cw, gap.min.y, top + cw);
  add(s0, s1, top, top + cw);
}

/**
 * Walls, floors, ceilings and lamps for every room, plus the roof surface and parapet.
 * Returns one group per room index (the roof at ROOF_INDEX).
 */
export function buildRoomShells(b: Building): THREE.Group[] {
  const sets = Array.from({ length: b.rooms.length + 1 }, () => new MeshSet());
  const themes = roomThemes(b.seed, b.rooms.length);
  for (const s of b.solids) {
    const set = sets[s.room]!;
    if (s.room === ROOF_INDEX) {
      if (s.kind === 'parapet') set.get('brick').addBox(s.box, sunLight, { tile: 1 });
      else set.get('concrete').addBox(s.box, sunLight, { tile: 3, segment: 4 });
      continue;
    }
    const r = b.rooms[s.room]!;
    const storey = STOREYS[r.floor % STOREYS.length]!;
    const light = roomLight(r);
    if (s.kind === 'wall' || s.kind === 'cover')
      set.get(wallpaperTexture(themes[s.room]!)).addBox(s.box, light, { tile: WALLPAPER.tile });
    else if (s.kind === 'floor')
      set.get(storey.floor).addBox(s.box, light, { tile: storey.floorTile });
    else set.get('ceiling').addBox(s.box, light, { tile: 1.2 });
  }
  for (const s of b.solids) {
    if (s.kind === 'wall' && s.room !== ROOF_INDEX)
      addSkirting(sets[s.room]!, b.rooms[s.room]!, s.box);
  }
  for (const d of b.doors) {
    for (const ri of [d.a, d.b]) addCasing(sets[ri]!, b.rooms[ri]!, d.box, d.along);
  }
  for (const r of b.rooms) {
    const p = lampPos(r);
    const h = ROOM_LIGHT.lampSize / 2;
    const box: Aabb = {
      min: { x: p.x - h, y: p.y + 0.12, z: p.z - h },
      max: { x: p.x + h, y: r.bounds.max.y, z: p.z + h },
    };
    sets[r.index]!.get('lamp').addBox(box, flatLight(1.15), { uv: 'fit', segment: 2 });
  }
  return sets.map((set) => {
    const g = new THREE.Group();
    set.addTo(g);
    return g;
  });
}
