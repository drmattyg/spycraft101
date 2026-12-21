import * as THREE from 'three';
import { WEAPONS, type WeaponKind } from '@spycraft/shared';
import { gunModel } from './guns.ts';
import { at, limb, roundedBox, shaded } from './shapes.ts';
import { blastTexture } from './effects.ts';

/**
 * First-person weapon models, held in view space (camera looks down -z, x right, y up).
 * Built from boxes like everything else; drawn after the world on a cleared depth buffer so
 * they never poke through walls.
 */

const SKIN = 0xe0b48c;
const SLEEVE = 0x15151c;
const CUFF = 0xf2f2f2;
/** Resting distance of the fists in front of the eye. */
export const FIST_Z = -0.52;

export interface ViewModel {
  root: THREE.Group;
  /** Where the muzzle flash appears, in the root's space. Null for melee. */
  muzzle: THREE.Vector3 | null;
  melee: boolean;
}

/** Hand, cuff and sleeve gripping at the origin, sleeve running back toward the camera. */
function hand(off = false): THREE.Group {
  const g = new THREE.Group();
  const s = off ? -1 : 1;
  // Palm round the grip, curled fingers in front of it, thumb along the side.
  g.add(at(shaded(roundedBox(0.05, 0.065, 0.06, 0.018), SKIN), 0.002 * s, -0.035, 0.012));
  g.add(at(shaded(roundedBox(0.046, 0.05, 0.022, 0.009), SKIN), 0, -0.04, -0.026));
  g.add(at(shaded(roundedBox(0.016, 0.018, 0.045, 0.007), SKIN), -0.026 * s, -0.005, -0.01));
  // Cuff and sleeve, angled down and back out of view.
  const arm = new THREE.Group();
  arm.position.set(0.01 * s, -0.05, 0.04);
  arm.rotation.x = -1.2;
  arm.add(shaded(limb(0.03, 0.03, 0.03, 10), CUFF));
  arm.add(at(shaded(limb(0.036, 0.045, 0.3, 10), SLEEVE), 0, -0.028, 0));
  g.add(arm);
  return g;
}

/** Where each gun sits in view, and how it is turned. Two-handed guns sit more central. */
const PLACE: Record<string, { at: THREE.Vector3; rot?: THREE.Euler }> = {
  default: { at: new THREE.Vector3(0.15, -0.145, -0.36) },
  shotgun: { at: new THREE.Vector3(0.11, -0.13, -0.3) },
  smg: { at: new THREE.Vector3(0.12, -0.14, -0.3) },
  flamethrower: { at: new THREE.Vector3(0.12, -0.15, -0.32) },
  rpg: { at: new THREE.Vector3(0.17, -0.16, -0.36) },
  blowgun: { at: new THREE.Vector3(0.05, -0.1, -0.2), rot: new THREE.Euler(0.08, 0, 0) },
  webShooter: { at: new THREE.Vector3(0.16, -0.17, -0.32) },
  pipe: {
    at: new THREE.Vector3(0.24, -0.27, -0.45),
    rot: new THREE.Euler(Math.PI / 2 - 0.5, 0, 0.55),
  },
};

function fists(): ViewModel {
  const root = new THREE.Group();
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.add(shaded(roundedBox(0.075, 0.07, 0.08, 0.022), SKIN));
    // Knuckles and thumb.
    g.add(at(shaded(roundedBox(0.07, 0.03, 0.03, 0.012), SKIN), 0, 0.018, -0.04));
    g.add(at(shaded(roundedBox(0.02, 0.022, 0.05, 0.008), SKIN), -0.035 * s, -0.012, -0.02));
    const arm = new THREE.Group();
    arm.position.set(0, -0.015, 0.035);
    arm.rotation.x = -1.3;
    arm.add(shaded(limb(0.038, 0.038, 0.03, 10), CUFF));
    arm.add(at(shaded(limb(0.042, 0.05, 0.3, 10), SLEEVE), 0, -0.028, 0));
    g.add(arm);
    g.position.set(s * 0.2, -0.17, FIST_Z);
    g.rotation.set(0.15, -s * 0.15, 0);
    g.name = s < 0 ? 'left' : 'right';
    root.add(g);
  }
  return { root, muzzle: null, melee: true };
}

export function buildViewModel(kind: WeaponKind): ViewModel {
  if (kind === 'fists') return fists();
  const def = WEAPONS[kind] as { color: number; mode: string } | undefined;
  const gun = gunModel(kind, def?.color);
  const place = PLACE[kind] ?? PLACE.default!;
  const inner = new THREE.Group();
  inner.add(gun.group);
  // The blowgun is held to the lips with the off hand only.
  if ((kind as string) !== 'blowgun') gun.group.add(hand());
  if (gun.support) {
    const h = hand(true);
    h.position.copy(gun.support);
    gun.group.add(h);
  }
  inner.position.copy(place.at);
  if (place.rot) inner.rotation.copy(place.rot);
  inner.updateMatrix();
  const root = new THREE.Group();
  root.add(inner);
  return {
    root,
    muzzle: gun.muzzle ? gun.muzzle.clone().applyMatrix4(inner.matrix) : null,
    melee: def?.mode === 'melee',
  };
}

/** A spiky muzzle blast: crossed starburst quads, popped and spun on each shot. */
export function muzzleFlash(): THREE.Group {
  const mat = new THREE.MeshBasicMaterial({
    map: blastTexture(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const g = new THREE.Group();
  const front = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), mat);
  g.add(front);
  for (const r of [0, Math.PI / 2]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.18), mat);
    side.position.z = -0.12;
    side.rotation.set(0, Math.PI / 2, r);
    g.add(side);
  }
  return g;
}
