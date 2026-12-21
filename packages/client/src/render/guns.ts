import * as THREE from 'three';
import { blob, limb, roundedBox, shaded } from './shapes.ts';
import type { Skin } from './models.ts';

/**
 * Gun models in one canonical frame, shared by the first-person view, pickups and the guns
 * other spies hold: origin at the grip, barrel pointing down -z, up is +y. Built from rounded
 * low-poly shapes. Some are deliberately silly (raygun, chicken gun, fart gun).
 */

export interface GunModel {
  group: THREE.Group;
  /** Muzzle position in the gun's frame; null for melee. */
  muzzle: THREE.Vector3 | null;
  /** Held with both hands (the off hand goes to `support`). */
  support: THREE.Vector3 | null;
}

const C = {
  black: 0x1c1d21,
  gunmetal: 0x34373d,
  steel: 0x9aa0a8,
  walnut: 0x6a3f22,
  brass: 0xd4a640,
  olive: 0x4f5a2a,
  red: 0xc0262a,
  yellow: 0xf2c12e,
  green: 0x3fae4a,
  lime: 0x9cff60,
  blue: 0x2a6ad8,
  cyan: 0x60e8ff,
  orange: 0xf07a1a,
  white: 0xf2f2ee,
  bamboo: 0xc8b070,
  rubber: 0xf4d030,
};

/** Little kit for placing shapes in a gun's frame. */
class Kit {
  readonly g = new THREE.Group();
  /** Rounded box centred at (x, y, z). */
  box(
    skin: Skin,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    r = 0.006,
    rx = 0,
  ): this {
    const m = shaded(roundedBox(w, h, d, Math.min(r, w / 2, h / 2, d / 2) * 0.99, 1), skin);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    this.g.add(m);
    return this;
  }
  /** Tube from (x, y, z) running `len` down -z, radius r0 at the start and r1 at the end. */
  tube(
    skin: Skin,
    r0: number,
    r1: number,
    len: number,
    x: number,
    y: number,
    z: number,
    sides = 10,
  ): this {
    const m = shaded(limb(r0, r1, len, sides), skin);
    m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    this.g.add(m);
    return this;
  }
  /** Squashed ball centred at (x, y, z). */
  ball(skin: Skin, rx: number, ry: number, rz: number, x: number, y: number, z: number): this {
    const m = shaded(blob(rx, ry, rz, 10, 7), skin);
    m.position.set(x, y, z);
    this.g.add(m);
    return this;
  }
  /** Grip angled back like a pistol's. */
  grip(skin: Skin, h = 0.09, x = 0): this {
    return this.box(skin, 0.028, h, 0.045, x, -h / 2 + 0.01, 0.01, 0.008, -0.25);
  }
  guard(): this {
    return this.box(C.black, 0.008, 0.012, 0.045, 0, -0.012, -0.03, 0.003);
  }
}

type Build = (k: Kit) => Omit<GunModel, 'group'>;

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const GUNS: Record<string, Build> = {
  handgun: (k) => {
    k.box(C.gunmetal, 0.03, 0.034, 0.2, 0, 0.04, -0.07, 0.008);
    for (let i = 0; i < 5; i++) k.box(C.black, 0.031, 0.022, 0.004, 0, 0.042, 0.005 - i * 0.008);
    k.box(C.black, 0.028, 0.022, 0.15, 0, 0.014, -0.05);
    k.box(C.black, 0.006, 0.008, 0.01, 0, 0.06, -0.16);
    k.grip(C.walnut).guard();
    return { muzzle: v(0, 0.04, -0.175), support: null };
  },
  revolver: (k) => {
    k.tube(C.steel, 0.012, 0.012, 0.2, 0, 0.05, -0.06);
    k.box(C.steel, 0.008, 0.01, 0.18, 0, 0.065, -0.15, 0.003);
    k.box(C.brass, 0.006, 0.016, 0.01, 0, 0.068, -0.25);
    k.tube(C.gunmetal, 0.028, 0.028, 0.06, 0, 0.045, 0.0, 12);
    k.tube(C.brass, 0.01, 0.01, 0.065, 0, 0.045, 0.002, 8);
    k.box(C.steel, 0.024, 0.04, 0.09, 0, 0.03, 0.01, 0.006);
    k.box(C.steel, 0.008, 0.02, 0.015, 0, 0.065, 0.05, 0.003, 0.5);
    k.grip(C.walnut, 0.1).guard();
    k.box(C.brass, 0.03, 0.01, 0.03, 0, -0.08, 0.035, 0.004);
    return { muzzle: v(0, 0.05, -0.26), support: null };
  },
  shotgun: (k) => {
    k.tube(C.black, 0.016, 0.016, 0.62, 0, 0.04, -0.05);
    k.tube(C.black, 0.013, 0.013, 0.5, 0, 0.01, -0.05);
    k.tube(C.walnut, 0.024, 0.024, 0.16, 0, 0.012, -0.3, 10);
    for (let i = 0; i < 5; i++) k.box(0x4a2a14, 0.05, 0.004, 0.006, 0, 0.012, -0.32 - i * 0.025);
    k.box(C.gunmetal, 0.042, 0.06, 0.14, 0, 0.025, 0.0, 0.01);
    k.box(C.walnut, 0.04, 0.06, 0.28, 0, -0.005, 0.2, 0.015, 0.15);
    k.box(C.black, 0.042, 0.08, 0.02, 0, -0.03, 0.34, 0.006, 0.15);
    k.grip(C.walnut, 0.07).guard();
    return { muzzle: v(0, 0.04, -0.68), support: v(0, -0.01, -0.38) };
  },
  smg: (k) => {
    k.box(C.black, 0.04, 0.06, 0.24, 0, 0.035, -0.06, 0.008);
    k.tube(C.gunmetal, 0.022, 0.022, 0.12, 0, 0.04, -0.18, 8);
    for (let i = 0; i < 4; i++) k.box(C.black, 0.046, 0.004, 0.004, 0, 0.04, -0.2 - i * 0.025);
    // Long banana magazine with a strip of orange tape.
    k.box(C.gunmetal, 0.022, 0.16, 0.035, 0, -0.07, -0.1, 0.006, 0.25);
    k.box(C.orange, 0.024, 0.03, 0.036, 0, -0.04, -0.093, 0.004, 0.25);
    k.box(C.black, 0.01, 0.025, 0.012, 0, 0.075, -0.02);
    k.box(C.steel, 0.012, 0.012, 0.2, 0, 0.02, 0.15, 0.004);
    k.grip(C.black, 0.08).guard();
    return { muzzle: v(0, 0.04, -0.3), support: v(0, -0.02, -0.11) };
  },
  taser: (k) => {
    k.box(C.yellow, 0.04, 0.055, 0.16, 0, 0.035, -0.05, 0.015);
    for (let i = 0; i < 3; i++) k.box(C.black, 0.042, 0.057, 0.012, 0, 0.035, -0.11 + i * 0.04);
    k.box(C.black, 0.044, 0.04, 0.02, 0, 0.035, -0.14, 0.006);
    for (const s of [-1, 1]) k.box(C.steel, 0.004, 0.004, 0.03, s * 0.012, 0.035, -0.165, 0.001);
    k.grip(C.black, 0.085).guard();
    return { muzzle: v(0, 0.035, -0.18), support: null };
  },
  laser: (k) => {
    // Pulp-sci-fi raygun: bulbous body, cooling fins, glowing emitter rings.
    k.ball(C.red, 0.035, 0.035, 0.06, 0, 0.04, -0.02);
    k.tube(C.steel, 0.02, 0.01, 0.13, 0, 0.04, -0.06);
    for (let i = 0; i < 3; i++)
      k.tube(C.lime, 0.018 - i * 0.003, 0.018 - i * 0.003, 0.008, 0, 0.04, -0.1 - i * 0.03);
    k.ball(C.lime, 0.012, 0.012, 0.012, 0, 0.04, -0.2);
    for (const s of [-1, 1]) k.box(C.steel, 0.004, 0.05, 0.05, s * 0.032, 0.05, 0.0, 0.002);
    k.box(C.steel, 0.004, 0.04, 0.05, 0, 0.085, 0.0, 0.002);
    k.ball(C.steel, 0.02, 0.02, 0.02, 0, 0.04, 0.05);
    k.grip(C.red, 0.08).guard();
    return { muzzle: v(0, 0.04, -0.21), support: null };
  },
  rpg: (k) => {
    k.tube(C.olive, 0.045, 0.045, 0.75, 0, 0.06, 0.32, 12);
    k.tube(C.olive, 0.05, 0.06, 0.08, 0, 0.06, 0.4, 12);
    // Warhead sticking out the front.
    k.tube(0x5a6a3a, 0.04, 0.055, 0.06, 0, 0.06, -0.43);
    k.tube(0x5a6a3a, 0.055, 0.008, 0.14, 0, 0.06, -0.49);
    k.box(C.black, 0.02, 0.06, 0.04, -0.03, 0.12, -0.05, 0.005);
    k.box(C.walnut, 0.06, 0.05, 0.14, 0, 0.0, -0.05, 0.012);
    k.grip(C.black, 0.08).guard();
    return { muzzle: v(0, 0.06, -0.63), support: v(0, 0.0, -0.22) };
  },
  blowgun: (k) => {
    k.tube(C.bamboo, 0.016, 0.014, 0.7, 0, 0.0, 0.15, 8);
    for (let i = 0; i < 5; i++) k.tube(0x8a6a30, 0.018, 0.018, 0.01, 0, 0.0, 0.1 - i * 0.14, 8);
    k.tube(C.green, 0.02, 0.02, 0.03, 0, 0.0, 0.16, 8);
    return { muzzle: v(0, 0, -0.56), support: v(0, -0.02, -0.25) };
  },
  webShooter: (k) => {
    // A wrist gadget: chunky red and blue cuff, a spinneret, a palm trigger.
    k.tube(C.red, 0.04, 0.04, 0.09, 0, 0.0, 0.12, 12);
    k.tube(C.blue, 0.042, 0.042, 0.02, 0, 0.0, 0.1, 12);
    k.box(C.steel, 0.03, 0.025, 0.05, 0, 0.045, 0.06, 0.008);
    k.tube(C.white, 0.012, 0.006, 0.05, 0, 0.045, 0.035, 8);
    k.ball(C.white, 0.02, 0.02, 0.02, 0, 0.07, 0.08);
    return { muzzle: v(0, 0.045, -0.02), support: null };
  },
  fartGun: (k) => {
    // Green gas tank, a brass horn bell, a pump bulb. Ridiculous on purpose.
    k.ball(C.green, 0.035, 0.035, 0.07, 0, 0.05, 0.0);
    k.tube(C.brass, 0.012, 0.012, 0.08, 0, 0.05, -0.06);
    k.tube(C.brass, 0.014, 0.05, 0.08, 0, 0.05, -0.13, 12);
    k.ball(0x7a3a2a, 0.025, 0.025, 0.025, 0, 0.1, 0.03);
    k.box(C.lime, 0.072, 0.02, 0.04, 0, 0.05, 0.0, 0.006);
    k.grip(C.walnut).guard();
    return { muzzle: v(0, 0.05, -0.22), support: null };
  },
  chickenGun: (k) => {
    // A rubber chicken with a pistol grip; eggs come out of the beak.
    k.ball(C.rubber, 0.05, 0.045, 0.1, 0, 0.06, -0.02);
    k.ball(C.rubber, 0.035, 0.035, 0.035, 0, 0.1, -0.12);
    k.tube(C.orange, 0.014, 0.002, 0.04, 0, 0.1, -0.15, 6);
    k.box(C.red, 0.008, 0.03, 0.04, 0, 0.14, -0.12, 0.004);
    k.box(C.red, 0.006, 0.02, 0.012, 0, 0.08, -0.15, 0.003);
    for (const s of [-1, 1]) {
      k.ball(0x111111, 0.006, 0.008, 0.006, s * 0.03, 0.11, -0.135);
      k.ball(C.rubber, 0.01, 0.035, 0.06, s * 0.05, 0.06, -0.01);
    }
    k.ball(C.white, 0.018, 0.024, 0.018, 0, 0.12, 0.05);
    k.grip(C.walnut).guard();
    return { muzzle: v(0, 0.1, -0.19), support: null };
  },
  flamethrower: (k) => {
    k.tube(C.red, 0.045, 0.045, 0.25, 0, -0.01, 0.12, 12);
    k.ball(C.red, 0.045, 0.03, 0.045, 0, -0.01, 0.12);
    k.tube(C.steel, 0.018, 0.022, 0.32, 0, 0.05, 0.02, 10);
    k.tube(C.black, 0.024, 0.024, 0.05, 0, 0.05, -0.3, 10);
    k.box(C.steel, 0.01, 0.06, 0.01, 0, 0.02, -0.04);
    k.grip(C.black, 0.08).guard();
    return { muzzle: v(0, 0.05, -0.36), support: v(0, -0.02, -0.12) };
  },
  pipe: (k) => {
    k.tube(C.steel, 0.02, 0.02, 0.6, 0, 0, 0.05, 8);
    k.tube(0x6a6e74, 0.028, 0.028, 0.04, 0, 0, -0.53, 8);
    k.tube(0x6a6e74, 0.026, 0.026, 0.03, 0, 0, 0.06, 8);
    return { muzzle: null, support: null };
  },
};

/** A generic pistol in the weapon's colour, for kinds without a model yet. */
function generic(color: number): Build {
  return (k) => {
    k.box(color, 0.035, 0.04, 0.24, 0, 0.04, -0.08, 0.01);
    k.grip(color).guard();
    return { muzzle: v(0, 0.04, -0.2), support: null };
  };
}

const templates = new Map<string, GunModel>();

/** A fresh copy of a weapon's model. `fallbackColor` is used for kinds without a model. */
export function gunModel(kind: string, fallbackColor = 0x888888): GunModel {
  let t = templates.get(kind);
  if (!t) {
    const k = new Kit();
    const info = (GUNS[kind] ?? generic(fallbackColor))(k);
    t = { group: k.g, ...info };
    templates.set(kind, t);
  }
  return {
    group: t.group.clone(),
    muzzle: t.muzzle?.clone() ?? null,
    support: t.support?.clone() ?? null,
  };
}

export function hasGunModel(kind: string): boolean {
  return kind in GUNS;
}
