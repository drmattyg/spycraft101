import * as THREE from 'three';
import { WEAPONS, type WeaponKind } from '@spycraft/shared';
import { ModelBuilder, type Skin } from './models.ts';
import { customTexture } from './textures.ts';

/**
 * First-person weapon models, held in view space (camera looks down -z, x right, y up).
 * Built from boxes like everything else; drawn after the world on a cleared depth buffer so
 * they never poke through walls.
 */

const SKIN = 0xe0b48c;
const SLEEVE = 0x15151c;
const CUFF = 0xf2f2f2;
const GUNMETAL = 0x2a2c30;
const BLACK = 0x1a1b1e;
const WALNUT = 0x5a3a22;
/** Resting distance of the fists in front of the eye. */
export const FIST_Z = -0.52;

export interface ViewModel {
  root: THREE.Group;
  /** Where the muzzle flash appears, in the root's space. Null for melee. */
  muzzle: THREE.Vector3 | null;
  melee: boolean;
}

function hand(m: ModelBuilder, x: number, y: number, z: number): void {
  m.c(SKIN, x, y, z, 0.06, 0.075, 0.085);
  m.c(SKIN, x - 0.035, y + 0.02, z - 0.02, 0.02, 0.025, 0.05);
  m.c(CUFF, x + 0.005, y - 0.015, z + 0.065, 0.07, 0.07, 0.04);
  m.c(SLEEVE, x + 0.02, y - 0.04, z + 0.24, 0.095, 0.095, 0.3);
}

type Build = (m: ModelBuilder) => { muzzle: THREE.Vector3 | null; at: THREE.Vector3 };

const MODELS: Partial<Record<WeaponKind, Build>> = {
  handgun: (m) => {
    m.c(GUNMETAL, 0, 0.05, -0.085, 0.03, 0.036, 0.2);
    m.c(BLACK, 0, 0.068, -0.085, 0.012, 0.004, 0.19);
    m.c(BLACK, 0, 0.022, -0.06, 0.028, 0.024, 0.15);
    m.c(BLACK, 0, 0.004, -0.06, 0.008, 0.012, 0.04);
    m.c(0x3a2a20, 0, -0.03, 0.0, 0.03, 0.08, 0.05);
    m.c(0x3a2a20, 0, -0.065, 0.012, 0.03, 0.03, 0.05);
    hand(m, -0.005, -0.03, 0.005);
    return { muzzle: new THREE.Vector3(0, 0.05, -0.2), at: new THREE.Vector3(0.15, -0.145, -0.36) };
  },
  revolver: (m) => {
    m.c('metal', 0, 0.06, -0.17, 0.022, 0.024, 0.2);
    m.c('metal', 0, 0.075, -0.17, 0.006, 0.006, 0.19);
    m.c(0x45484e, 0, 0.05, -0.04, 0.05, 0.05, 0.065);
    m.c(0x34363a, 0, 0.05, -0.04, 0.052, 0.012, 0.06);
    m.c('metal', 0, 0.035, -0.02, 0.026, 0.05, 0.1);
    m.c('metal', 0, 0.075, 0.02, 0.01, 0.02, 0.02);
    m.c(WALNUT, 0, -0.025, 0.02, 0.03, 0.08, 0.05);
    m.c(WALNUT, 0, -0.06, 0.035, 0.032, 0.03, 0.05);
    hand(m, -0.005, -0.025, 0.025);
    return {
      muzzle: new THREE.Vector3(0, 0.06, -0.28),
      at: new THREE.Vector3(0.15, -0.145, -0.36),
    };
  },
  shotgun: (m) => {
    m.c(BLACK, 0, 0.04, -0.33, 0.028, 0.028, 0.6);
    m.c(BLACK, 0, 0.012, -0.28, 0.024, 0.024, 0.48);
    m.c(WALNUT, 0, 0.012, -0.36, 0.045, 0.045, 0.16);
    m.c(GUNMETAL, 0, 0.03, -0.02, 0.045, 0.06, 0.14);
    m.c(WALNUT, 0, 0.0, 0.13, 0.045, 0.07, 0.18);
    m.c(WALNUT, 0, -0.03, 0.27, 0.045, 0.1, 0.14);
    m.c(BLACK, 0, -0.01, 0.0, 0.008, 0.02, 0.04);
    hand(m, 0, -0.035, 0.07);
    // Left hand on the pump.
    m.c(SKIN, -0.03, 0.0, -0.36, 0.05, 0.06, 0.09);
    m.c(SLEEVE, -0.09, -0.1, -0.22, 0.08, 0.08, 0.28);
    return { muzzle: new THREE.Vector3(0, 0.04, -0.64), at: new THREE.Vector3(0.11, -0.13, -0.3) };
  },
  pipe: (m) => {
    // Held upright, angled over the shoulder by the root's rotation.
    m.c('metal', 0, 0.28, 0, 0.04, 0.6, 0.04);
    m.c(0x6a6e74, 0, 0.58, 0, 0.055, 0.05, 0.055);
    m.c(0x6a6e74, 0, -0.01, 0, 0.05, 0.03, 0.05);
    m.c(SKIN, 0, 0.06, 0, 0.075, 0.08, 0.07);
    m.c(CUFF, 0, 0.0, 0.03, 0.075, 0.04, 0.075);
    return { muzzle: null, at: new THREE.Vector3(0.24, -0.27, -0.45) };
  },
};

function fists(): ViewModel {
  const root = new THREE.Group();
  for (const s of [-1, 1]) {
    const m = new ModelBuilder();
    m.c(SKIN, 0, 0, 0, 0.075, 0.07, 0.08);
    m.c(SKIN, 0, 0.02, -0.04, 0.07, 0.03, 0.03);
    m.c(CUFF, 0, -0.01, 0.06, 0.08, 0.075, 0.04);
    m.c(SLEEVE, 0, -0.03, 0.11, 0.085, 0.085, 0.06);
    const g = m.build();
    g.position.set(s * 0.2, -0.17, FIST_Z);
    g.rotation.set(0.15, -s * 0.15, 0);
    g.name = s < 0 ? 'left' : 'right';
    root.add(g);
  }
  return { root, muzzle: null, melee: true };
}

function generic(kind: WeaponKind): Build {
  const color = WEAPONS[kind].color as Skin;
  return (m) => {
    m.c(color, 0, 0.045, -0.12, 0.035, 0.04, 0.26);
    m.c(color, 0, -0.02, 0.0, 0.03, 0.09, 0.05);
    hand(m, -0.005, -0.03, 0.005);
    return {
      muzzle: new THREE.Vector3(0, 0.045, -0.26),
      at: new THREE.Vector3(0.15, -0.145, -0.36),
    };
  };
}

export function buildViewModel(kind: WeaponKind): ViewModel {
  if (kind === 'fists') return fists();
  const m = new ModelBuilder();
  const { muzzle, at } = (MODELS[kind] ?? generic(kind))(m);
  const inner = m.build();
  inner.position.copy(at);
  if (kind === 'pipe') inner.rotation.set(-0.5, 0, 0.55);
  inner.updateMatrix();
  const root = new THREE.Group();
  root.add(inner);
  return {
    root,
    muzzle: muzzle ? muzzle.clone().applyMatrix4(inner.matrix) : null,
    melee: WEAPONS[kind].mode === 'melee',
  };
}

/** A star-shaped muzzle flash: two crossed quads with a radial glow texture. */
export function muzzleFlash(): THREE.Group {
  const tex = customTexture('muzzle', 32, 32, (g) => {
    const grad = g.ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,230,1)');
    grad.addColorStop(0.35, 'rgba(255,210,90,0.9)');
    grad.addColorStop(1, 'rgba(255,120,20,0)');
    g.ctx.fillStyle = grad;
    g.ctx.fillRect(0, 0, 32, 32);
  });
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const g = new THREE.Group();
  for (const r of [0, Math.PI / 2]) {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), mat);
    q.rotation.z = r + Math.PI / 4;
    g.add(q);
    const side = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.22), mat);
    side.rotation.set(0, Math.PI / 2, r);
    g.add(side);
  }
  return g;
}
