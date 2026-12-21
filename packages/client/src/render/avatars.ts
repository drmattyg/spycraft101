import * as THREE from 'three';
import { TUNING, type AvatarId, type ItemKind, type WeaponKind } from '@spycraft/shared';
import { itemModel } from './models.ts';
import { at, blob, limb, roundedBox, shaded } from './shapes.ts';
import { customTexture, type Painter } from './textures.ts';

/**
 * Jointed spies in the N64 style, built in code from rounded low-poly shapes: tapered limbs,
 * rounded torso and head, a painted 64 px face, outfit textures. Looks are data, so new
 * characters are mostly a new entry in LOOKS. Animation is procedural (walk cycle, idle
 * breathing, gun hold, falling dead).
 */

type Outfit = 'tux' | 'catsuit';
type HairStyle = 'slick' | 'ponytail';

interface Look {
  skin: number;
  hair: number;
  hairStyle: HairStyle;
  lips: number;
  eyes: number;
  outfit: Outfit;
  /** Main garment colour, and the trim (lapels, belt, zip). */
  cloth: number;
  trim: number;
  shirt: number | null;
  shoes: number;
  /** Knee-high boots with heels instead of shoes. */
  boots: boolean;
  /** Width multipliers: shoulders, waist, hips. */
  shoulders: number;
  waist: number;
  hips: number;
  bust: number;
  /** Eye make-up and lashes on the face texture. */
  lashes: boolean;
  /** Stubble shadow on the jaw. */
  jaw: boolean;
}

/** Character looks (see docs/CONTENT.md). Unknown avatars fall back to the first. */
export const LOOKS: Record<AvatarId, Look> = {
  walther: {
    skin: 0xe2b48c,
    hair: 0x241810,
    hairStyle: 'slick',
    lips: 0xa86a5a,
    eyes: 0x3a5a7a,
    outfit: 'tux',
    cloth: 0x16161e,
    trim: 0x050508,
    shirt: 0xf4f4f0,
    shoes: 0x060606,
    boots: false,
    shoulders: 1.15,
    waist: 0.95,
    hips: 0.95,
    bust: 0,
    lashes: false,
    jaw: true,
  },
  ginger: {
    skin: 0xf2c9a2,
    hair: 0xd9531e,
    hairStyle: 'ponytail',
    lips: 0xc81830,
    eyes: 0x3a8a4a,
    outfit: 'catsuit',
    cloth: 0x1a1a24,
    trim: 0xd4af37,
    shirt: null,
    shoes: 0x0a0a0c,
    boots: true,
    shoulders: 0.9,
    waist: 0.7,
    hips: 1.5,
    bust: 1.35,
    lashes: true,
    jaw: false,
  },
};

/** Animation tuning. */
export const AVATAR_ANIM = {
  /** Stride phase per metre walked. */
  stride: 2.6,
  legSwing: 0.65,
  kneeBend: 0.9,
  armSwing: 0.5,
  bob: 0.045,
  /** Seconds to fall over when killed. */
  fall: 0.45,
  /** How quickly measured speed follows movement (per second). */
  speedSmoothing: 10,
};

const hexc = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;

/** 64 px face: brows, eyes with irises and highlights, nose shading, lips, hairline. */
function faceDraw(l: Look) {
  return (g: Painter) => {
    const c = g.ctx;
    g.fill(l.skin);
    g.noise(0.03);
    // Cheek and jaw shading.
    g.fill(l.skin, 0, 44, g.w, 20, 0.93);
    g.fill(l.skin, 0, 0, 6, g.h, 0.9);
    g.fill(l.skin, g.w - 6, 0, 6, g.h, 0.9);
    if (l.jaw) {
      c.fillStyle = 'rgba(40,30,30,0.09)';
      c.fillRect(8, 46, 48, 16);
    }
    // Hairline.
    g.fill(l.hair, 0, 0, g.w, 12);
    for (let x = 0; x < g.w; x += 4) g.fill(l.hair, x, 12, 4, (x * 7) % 5);
    // Brows.
    c.fillStyle = hexc(l.hair);
    c.beginPath();
    c.moveTo(12, 22);
    c.lineTo(26, 19);
    c.lineTo(27, 22);
    c.lineTo(13, 25);
    c.moveTo(52, 22);
    c.lineTo(38, 19);
    c.lineTo(37, 22);
    c.lineTo(51, 25);
    c.fill();
    // Eyes.
    for (const ex of [19, 45]) {
      c.fillStyle = '#f4f0ea';
      c.beginPath();
      c.ellipse(ex, 29, 6.5, 3.2, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = hexc(l.eyes);
      c.beginPath();
      c.arc(ex, 29, 2.8, 0, Math.PI * 2);
      c.fill();
      g.fill(0x101010, ex - 1, 28, 2, 2);
      g.fill(0xffffff, ex + 1, 27, 1, 1);
      // Upper lid line (and lashes).
      c.strokeStyle = l.lashes ? '#111' : hexc(l.skin, 0.6);
      c.lineWidth = l.lashes ? 2 : 1;
      c.beginPath();
      c.ellipse(ex, 29, 7, 3.6, 0, Math.PI * 1.05, Math.PI * 1.95);
      c.stroke();
      if (l.lashes) {
        const out = ex < 32 ? -1 : 1;
        c.beginPath();
        c.moveTo(ex + out * 6, 27);
        c.lineTo(ex + out * 9, 24);
        c.stroke();
        c.fillStyle = 'rgba(90,60,120,0.35)';
        c.fillRect(ex - 6, 23, 12, 3);
      }
    }
    // Nose: a shadow down one side and under the tip.
    c.fillStyle = hexc(l.skin, 1);
    g.fill(l.skin, 33, 30, 3, 12, 0.85);
    g.fill(l.skin, 28, 42, 9, 2, 0.8);
    // Mouth.
    c.fillStyle = hexc(l.lips);
    c.beginPath();
    c.moveTo(24, 50);
    c.quadraticCurveTo(32, l.lashes ? 46 : 48, 40, 50);
    c.quadraticCurveTo(32, l.lashes ? 56 : 53, 24, 50);
    c.fill();
    g.fill(l.lips, 25, 50, 14, 1, 0.6);
    if (l.lashes) g.fill(0xffffff, 29, 52, 3, 1, 0.8);
  };
}

/** Cloth with a faint weave (tux) or a glossy sheen stripe (catsuit). */
function clothTexture(l: Look): THREE.Texture {
  return customTexture(`cloth:${l.outfit}:${l.cloth}`, 32, 32, (g) => {
    g.fill(l.cloth);
    if (l.outfit === 'tux') {
      for (let y = 0; y < g.h; y += 2) g.fill(l.cloth, 0, y, g.w, 1, 1.15);
      g.noise(0.06);
    } else {
      for (let x = 0; x < g.w; x++) {
        const k =
          1 +
          1.2 * Math.max(0, 1 - Math.abs(x - 10) / 5) +
          0.5 * Math.max(0, 1 - Math.abs(x - 24) / 3);
        g.fill(l.cloth, x, 0, 1, g.h, k);
      }
      g.noise(0.03);
    }
  });
}

/** Joint pivots of a rig, in the order the walk cycle drives them. */
interface Joints {
  body: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  shoulderL: THREE.Group;
  shoulderR: THREE.Group;
  elbowL: THREE.Group;
  elbowR: THREE.Group;
  hipL: THREE.Group;
  hipR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  handR: THREE.Group;
}

function joint(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/** Guns are held out in front; melee weapons and fists hang at the side. */
const TWO_HANDED: readonly WeaponKind[] = ['shotgun'];

export class AvatarRig {
  readonly root = new THREE.Group();
  private j: Joints;
  private phase = 0;
  private speed = 0;
  private last = new THREE.Vector3();
  private hasLast = false;
  private fallen = 0;
  private weapon: WeaponKind | null = null;
  private time = Math.random() * 10;

  constructor(avatar: AvatarId) {
    const l = LOOKS[avatar] ?? LOOKS.walther;
    const H = TUNING.player.height;
    const body = joint(this.root, 0, 0, 0);
    const legLen = H * 0.5;
    const pelvis = joint(body, 0, legLen, 0);
    const torso = joint(pelvis, 0, 0.08, 0);
    const torsoH = H * 0.3;
    const head = joint(torso, 0, torsoH + 0.04, 0);
    const sw = 0.18 * l.shoulders;
    const shoulderL = joint(torso, -sw - 0.04, torsoH - 0.05, 0);
    const shoulderR = joint(torso, sw + 0.04, torsoH - 0.05, 0);
    const upperArm = 0.28;
    const elbowL = joint(shoulderL, 0, -upperArm, 0);
    const elbowR = joint(shoulderR, 0, -upperArm, 0);
    const hw = 0.085 * l.hips;
    const hipL = joint(pelvis, -hw, -0.02, 0);
    const hipR = joint(pelvis, hw, -0.02, 0);
    const thigh = legLen * 0.48;
    const kneeL = joint(hipL, 0, -thigh, 0);
    const kneeR = joint(hipR, 0, -thigh, 0);
    const handR = joint(elbowR, 0, -0.27, 0);
    this.j = {
      body,
      pelvis,
      torso,
      head,
      shoulderL,
      shoulderR,
      elbowL,
      elbowR,
      hipL,
      hipR,
      kneeL,
      kneeR,
      handR,
    };

    const cloth = clothTexture(l);
    const legsSkin = l.outfit === 'tux' ? l.cloth : cloth;

    // Hips: rounded, wide on curvy figures; jacket tails over them for the tux.
    pelvis.add(at(shaded(roundedBox(0.3 * l.hips, 0.2, 0.2, 0.07), legsSkin), 0, 0.0, 0));
    if (l.outfit === 'tux')
      pelvis.add(at(shaded(roundedBox(0.34 * l.hips, 0.22, 0.22, 0.04), cloth), 0, 0.04, 0.01));

    // Torso: tapered waist up to a rounded chest.
    const waist = 0.12 * l.waist;
    torso.add(
      at(
        shaded(limb(waist * 1.15, 0.13 * l.hips, torsoH * 0.5, 10, 0.75), cloth),
        0,
        torsoH * 0.5,
        0,
      ),
    );
    torso.add(
      at(
        shaded(roundedBox(0.34 * l.shoulders, torsoH * 0.55, 0.2, 0.07), cloth),
        0,
        torsoH * 0.72,
        0,
      ),
    );
    if (l.outfit === 'tux') {
      // White shirt in the V of the jacket, satin lapels, bow tie, pocket square.
      torso.add(
        at(
          shaded(roundedBox(0.1, torsoH * 0.62, 0.02, 0.008), l.shirt ?? 0xffffff),
          0,
          torsoH * 0.64,
          -0.1,
        ),
      );
      for (const s of [-1, 1]) {
        torso.add(
          at(
            shaded(roundedBox(0.045, torsoH * 0.5, 0.015, 0.005), l.trim),
            s * 0.055,
            torsoH * 0.7,
            -0.108,
            0,
            0,
            s * 0.3,
          ),
        );
      }
      for (const s of [-1, 1])
        torso.add(
          at(shaded(blob(0.03, 0.018, 0.012, 6, 4), 0x050505), s * 0.028, torsoH - 0.02, -0.112),
        );
      torso.add(at(shaded(blob(0.012, 0.012, 0.012, 6, 4), 0x050505), 0, torsoH - 0.02, -0.115));
      torso.add(
        at(
          shaded(roundedBox(0.04, 0.02, 0.01, 0.004), 0xf4f4f0),
          0.11 * l.shoulders,
          torsoH * 0.78,
          -0.105,
        ),
      );
      // Buttons.
      for (const y of [0.35, 0.5])
        torso.add(at(shaded(blob(0.008, 0.008, 0.006, 5, 3), 0x050505), 0, torsoH * y, -0.098));
    } else {
      // Zip, belt with a gold buckle.
      torso.add(
        at(shaded(roundedBox(0.008, torsoH * 0.85, 0.01, 0.003), 0xb0b0b8), 0, torsoH * 0.5, -0.1),
      );
      torso.add(at(shaded(limb(waist * 1.2, waist * 1.2, 0.035, 12, 0.8), 0x111114), 0, 0.06, 0));
      torso.add(at(shaded(roundedBox(0.045, 0.035, 0.012, 0.005), l.trim), 0, 0.045, -waist * 1.0));
    }
    if (l.bust > 0) {
      for (const s of [-1, 1]) {
        torso.add(
          at(
            shaded(blob(0.068 * l.bust, 0.062 * l.bust, 0.055 * l.bust), cloth),
            s * 0.062,
            torsoH * 0.66,
            -0.085,
          ),
        );
      }
    }
    torso.add(at(shaded(limb(0.045, 0.05, 0.09, 8), l.skin), 0, torsoH + 0.07, 0));
    if (l.outfit === 'tux')
      torso.add(at(shaded(limb(0.05, 0.055, 0.04, 8), l.shirt ?? 0xffffff), 0, torsoH + 0.02, 0));

    // Head: a rounded box with the face painted on the front.
    const face = customTexture(`face64:${avatar}`, 64, 64, faceDraw(l));
    head.add(
      at(
        shaded(roundedBox(0.165, 0.21, 0.185, 0.055, 2), [
          l.skin,
          l.skin,
          l.hair,
          l.skin,
          l.hair,
          face,
        ]),
        0,
        0.13,
        0,
      ),
    );
    // Ears.
    for (const s of [-1, 1])
      head.add(at(shaded(blob(0.012, 0.025, 0.018, 5, 4), l.skin), s * 0.085, 0.12, 0.01));
    if (l.hairStyle === 'slick') {
      head.add(at(shaded(blob(0.092, 0.055, 0.104, 10, 6), l.hair), 0, 0.215, 0.012));
      head.add(at(shaded(blob(0.03, 0.025, 0.05, 6, 4), l.hair), -0.04, 0.24, -0.05, 0, 0, 0.4));
    } else {
      head.add(at(shaded(blob(0.1, 0.07, 0.11, 10, 7), l.hair), 0, 0.21, 0.012));
      // Side-swept fringe, long hair down the back, high ponytail.
      head.add(at(shaded(blob(0.07, 0.035, 0.03, 8, 5), l.hair), -0.03, 0.22, -0.085, 0, 0, 0.35));
      head.add(at(shaded(roundedBox(0.17, 0.2, 0.05, 0.02), l.hair), 0, 0.1, 0.085));
      const tail = new THREE.Group();
      tail.position.set(0, 0.22, 0.1);
      tail.rotation.x = -0.5;
      tail.add(shaded(limb(0.04, 0.012, 0.36, 7), l.hair));
      tail.add(at(shaded(limb(0.03, 0.03, 0.025, 8), l.trim), 0, 0.01, 0));
      head.add(tail);
    }

    // Arms.
    for (const [shoulder, elbow] of [
      [shoulderL, elbowL],
      [shoulderR, elbowR],
    ] as const) {
      shoulder.add(shaded(blob(0.062, 0.055, 0.06), cloth));
      shoulder.add(shaded(limb(0.05, 0.042, upperArm, 8), cloth));
      elbow.add(shaded(limb(0.043, 0.035, 0.24, 8), cloth));
      if (l.outfit === 'tux')
        elbow.add(at(shaded(limb(0.037, 0.037, 0.03, 8), l.shirt ?? 0xffffff), 0, -0.235, 0));
      elbow.add(at(shaded(roundedBox(0.055, 0.085, 0.035, 0.014), l.skin), 0, -0.29, 0));
      elbow.add(at(shaded(roundedBox(0.02, 0.04, 0.02, 0.008), l.skin), -0.03, -0.27, -0.015));
    }

    // Legs: shapely thighs, boots or shoes.
    for (const [hip, knee] of [
      [hipL, kneeL],
      [hipR, kneeR],
    ] as const) {
      const thighTop = 0.072 * Math.max(1, l.hips * 0.75);
      hip.add(shaded(limb(thighTop, 0.052, thigh + 0.02, 9), legsSkin));
      const shin = thigh - 0.05;
      if (l.boots) {
        knee.add(shaded(limb(0.055, 0.042, shin, 9), l.shoes));
        knee.add(at(shaded(roundedBox(0.075, 0.06, 0.19, 0.025), l.shoes), 0, -shin - 0.02, -0.04));
        knee.add(at(shaded(roundedBox(0.03, 0.06, 0.03, 0.008), l.shoes), 0, -shin - 0.05, 0.035));
      } else {
        knee.add(shaded(limb(0.052, 0.042, shin, 9), legsSkin));
        knee.add(at(shaded(roundedBox(0.09, 0.07, 0.24, 0.03), l.shoes), 0, -shin - 0.03, -0.04));
      }
    }
  }

  /** Puts the weapon model in the right hand. */
  private setWeapon(kind: WeaponKind): void {
    if (kind === this.weapon) return;
    this.weapon = kind;
    this.j.handR.clear();
    if (kind === 'fists') return;
    const m = itemModel(kind as ItemKind);
    // Item models lie along +x with their top up; in the hand the barrel runs down the forearm.
    m.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, -1, 0),
        new THREE.Vector3(0, 0, -1),
        new THREE.Vector3(1, 0, 0),
      ),
    );
    m.position.set(0, -0.02, 0.03);
    this.j.handR.add(m);
  }

  /** Advances the animation. `pos` is where the spy stands this frame. */
  update(dt: number, pos: THREE.Vector3, yaw: number, dead: boolean, weapon: WeaponKind): void {
    const A = AVATAR_ANIM;
    this.time += dt;
    if (this.hasLast && dt > 0) {
      const moved = Math.hypot(pos.x - this.last.x, pos.z - this.last.z);
      // Teleports (respawn) are not walking.
      const v = moved > 2 ? 0 : moved / dt;
      this.speed += (v - this.speed) * Math.min(1, dt * A.speedSmoothing);
      this.phase += moved > 2 ? 0 : moved * A.stride;
    }
    this.last.copy(pos);
    this.hasLast = true;
    this.root.position.copy(pos);
    this.root.rotation.y = yaw;
    this.setWeapon(weapon);

    const j = this.j;
    this.fallen = dead ? Math.min(1, this.fallen + dt / A.fall) : 0;
    // Falls backwards, ending flat on the floor.
    const f = this.fallen * this.fallen;
    j.body.rotation.x = f * (Math.PI / 2);
    j.body.position.y = f * 0.12;

    const amt = dead ? 0 : Math.min(1, this.speed / TUNING.player.walkSpeed);
    const s = Math.sin(this.phase);
    const swing = s * A.legSwing * amt;
    j.hipL.rotation.x = swing;
    j.hipR.rotation.x = -swing;
    j.kneeL.rotation.x = -Math.max(0, -s) * A.kneeBend * amt;
    j.kneeR.rotation.x = -Math.max(0, s) * A.kneeBend * amt;
    j.pelvis.position.y = TUNING.player.height * 0.5 + Math.abs(Math.cos(this.phase)) * A.bob * amt;
    const breathe = Math.sin(this.time * 2.2) * 0.02;
    j.torso.rotation.x = breathe * 0.5 - 0.05 * amt;
    j.head.rotation.x = -breathe * 0.3;

    const gun = weapon !== 'fists' && weapon !== 'pipe';
    const armSwing = s * A.armSwing * amt;
    if (gun && !dead) {
      // Arm straight out, aiming where they face.
      j.shoulderR.rotation.set(Math.PI / 2 - 0.05, 0, 0.08);
      j.elbowR.rotation.set(0, 0, 0);
      if (TWO_HANDED.includes(weapon)) {
        j.shoulderL.rotation.set(Math.PI / 2 - 0.2, 0, -0.55);
        j.elbowL.rotation.set(0.3, 0, 0);
      } else {
        j.shoulderL.rotation.set(-armSwing, 0, -0.06);
        j.elbowL.rotation.set(0.2, 0, 0);
      }
    } else {
      j.shoulderR.rotation.set(armSwing, 0, 0.06);
      j.shoulderL.rotation.set(-armSwing, 0, -0.06);
      j.elbowR.rotation.set(0.25 + Math.max(0, armSwing), 0, 0);
      j.elbowL.rotation.set(0.25 + Math.max(0, -armSwing), 0, 0);
      if (dead) {
        j.shoulderR.rotation.set(-2.6 * f, 0, 0.3);
        j.shoulderL.rotation.set(-2.6 * f, 0, -0.3);
      }
    }
  }
}
