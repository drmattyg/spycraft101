import * as THREE from 'three';
import { ITEMS, type Aabb, type ItemKind } from '@spycraft/shared';
import { bakedMaterial, LitMeshBuilder, type BoxOptions, type LightFn } from './lit-mesh.ts';
import { toLinear } from './rooms.ts';
import { texture, type TextureName } from './textures.ts';

/** Simple fixed shading for small props: tops bright, sides a little darker. */
export const propLight: LightFn = (_px, _py, _pz, nx, ny, nz) => {
  const k = toLinear(0.72 + 0.28 * ny + 0.08 * nx - 0.04 * nz);
  return [k, k, k];
};

/** A material: a texture name, or a flat colour. */
export type Skin = TextureName | number | THREE.Texture;

const skinMaterials = new Map<Skin, THREE.Material>();
export function skinMaterial(skin: Skin): THREE.Material {
  let m = skinMaterials.get(skin);
  if (!m) {
    m =
      typeof skin === 'number'
        ? bakedMaterial(null, skin)
        : bakedMaterial(typeof skin === 'string' ? texture(skin) : skin);
    skinMaterials.set(skin, m);
  }
  return m;
}

/** Box from centre and size, for building models by hand. */
export function cbox(x: number, y: number, z: number, w: number, h: number, d: number): Aabb {
  return {
    min: { x: x - w / 2, y: y - h / 2, z: z - d / 2 },
    max: { x: x + w / 2, y: y + h / 2, z: z + d / 2 },
  };
}

/**
 * Builds a model out of boxes, one mesh per skin. `light` is evaluated in the model's own
 * coordinates; use `placedLight` to bake a room's lamp into furniture.
 */
export class ModelBuilder {
  private parts = new Map<Skin, LitMeshBuilder>();
  constructor(private light: LightFn = propLight) {}

  box(skin: Skin, b: Aabb, opts: BoxOptions = {}): this {
    let m = this.parts.get(skin);
    if (!m) {
      m = new LitMeshBuilder();
      this.parts.set(skin, m);
    }
    m.addBox(b, this.light, { segment: 0.25, tile: 0.5, ...opts });
    return this;
  }

  /** Box given by centre and size. */
  c(skin: Skin, x: number, y: number, z: number, w: number, h: number, d: number, o?: BoxOptions) {
    return this.box(skin, cbox(x, y, z, w, h, d), o);
  }

  build(): THREE.Group {
    const g = new THREE.Group();
    for (const [skin, m] of this.parts) if (!m.empty) g.add(m.build(skinMaterial(skin)));
    return g;
  }
}

/** Wraps a world-space light so it can be evaluated in a model's local frame. */
export function placedLight(light: LightFn, origin: THREE.Vector3, yaw: number): LightFn {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return (px, py, pz, nx, ny, nz) =>
    light(
      origin.x + px * c + pz * s,
      origin.y + py,
      origin.z - px * s + pz * c,
      nx * c + nz * s,
      ny,
      -nx * s + nz * c,
    );
}

// ---------------------------------------------------------------- items

const GOLD = 0xe8c040;

type ItemDraw = (m: ModelBuilder) => void;

/** Small hand-made models for items, about real size, lying flat, centred on the origin. */
const ITEM_MODELS: Partial<Record<ItemKind, ItemDraw>> = {
  key: (m) => {
    m.c(GOLD, -0.05, 0.005, 0, 0.05, 0.01, 0.05);
    m.c(GOLD, 0.02, 0.005, 0, 0.1, 0.008, 0.012);
    m.c(GOLD, 0.06, 0.005, 0.012, 0.008, 0.008, 0.02);
  },
  pipe: (m) => {
    m.c('metal', 0, 0.02, 0, 0.6, 0.04, 0.04);
    m.c(0x6a6e74, 0.3, 0.02, 0, 0.05, 0.05, 0.05);
  },
  handgun: (m) => {
    m.c(0x2a2c30, 0.02, 0.02, 0, 0.18, 0.03, 0.035);
    m.c(0x3a2a20, -0.05, 0.02, 0.06, 0.04, 0.03, 0.09);
  },
  revolver: (m) => {
    m.c('metal', 0.06, 0.02, 0, 0.16, 0.025, 0.025);
    m.c(0x45484e, -0.02, 0.025, 0, 0.06, 0.045, 0.045);
    m.c(0x5a3a22, -0.07, 0.02, 0.05, 0.04, 0.03, 0.08);
  },
  shotgun: (m) => {
    m.c(0x2a2c30, 0.12, 0.025, 0, 0.5, 0.035, 0.035);
    m.c(0x6b3a1e, -0.25, 0.03, 0.01, 0.3, 0.05, 0.06);
    m.c(0x6b3a1e, 0.1, 0.015, 0, 0.16, 0.03, 0.05);
  },
  ammo: (m) => {
    m.c(0x4a6b30, 0, 0.04, 0, 0.14, 0.08, 0.09);
    m.c(0xd8c070, 0, 0.081, 0, 0.1, 0.002, 0.05);
  },
  string: (m) => {
    m.c(0xe8e4d8, 0, 0.04, 0, 0.08, 0.08, 0.08);
    m.c(0x8a6a40, 0, 0.04, 0, 0.1, 0.03, 0.03);
  },
  springSnap: (m) => {
    m.c(0x7a5a3a, 0, 0.01, 0, 0.2, 0.02, 0.1);
    m.c('metal', 0, 0.03, 0.04, 0.18, 0.02, 0.01);
    m.c('metal', 0, 0.03, -0.04, 0.18, 0.02, 0.01);
    m.c('metal', -0.06, 0.03, 0, 0.03, 0.03, 0.03);
  },
  scanner: (m) => {
    m.c(0x30a0c0, 0, 0.02, 0, 0.1, 0.04, 0.16);
    m.c(0x80ffb0, 0, 0.041, -0.02, 0.07, 0.002, 0.07);
    m.c(0x202020, 0, 0.06, 0.07, 0.01, 0.06, 0.01);
  },
  gizmo: (m) => {
    m.c(GOLD, 0, 0.05, 0, 0.12, 0.1, 0.12);
    m.c(0xc03020, 0, 0.11, 0, 0.03, 0.02, 0.03);
    m.c('metal', 0.04, 0.15, 0.04, 0.01, 0.1, 0.01);
  },
  nuclearCodes: (m) => {
    m.c(0x2a2a30, 0, 0.04, 0, 0.3, 0.08, 0.22);
    m.c(GOLD, 0, 0.081, 0, 0.12, 0.004, 0.08);
    m.c(0x101010, 0, 0.1, -0.08, 0.1, 0.03, 0.02);
  },
  tape: (m) => {
    m.c(0x202024, 0, 0.012, 0, 0.1, 0.024, 0.064);
    m.c(GOLD, 0, 0.025, 0, 0.07, 0.003, 0.03);
  },
  chiliRecipe: (m) => {
    m.c(0xf2e8c8, 0, 0.004, 0, 0.13, 0.008, 0.09);
    m.c(0xb02010, 0, 0.009, 0, 0.04, 0.002, 0.03);
  },
};

const itemTemplates = new Map<ItemKind, THREE.Group>();

/** A fresh copy of an item's model. Unknown kinds get a box in the item's colour. */
export function itemModel(kind: ItemKind): THREE.Group {
  let t = itemTemplates.get(kind);
  if (!t) {
    const m = new ModelBuilder();
    const draw = ITEM_MODELS[kind];
    if (draw) draw(m);
    else m.c(ITEMS[kind]?.color ?? 0xff00ff, 0, 0.04, 0, 0.16, 0.08, 0.1);
    t = m.build();
    itemTemplates.set(kind, t);
  }
  return t.clone();
}

/** Largest horizontal size of a model, for fitting items into drawers. */
export function footprint(o: THREE.Object3D): number {
  const b = new THREE.Box3().setFromObject(o);
  return Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
}
