import * as THREE from 'three';
import { TUNING, type AvatarId, type ItemKind, type WeaponKind } from '@spycraft/shared';
import { itemModel, ModelBuilder } from './models.ts';
import { customTexture, type Painter } from './textures.ts';

/**
 * Low-poly jointed spies in the N64 style: boxes for limbs, a painted face, and a few
 * procedural animations (walk cycle, idle breathing, gun hold, falling dead).
 */

interface Look {
  skin: number;
  hair: number;
  lips: number;
  jacket: number;
  shirt: number | null;
  legs: number;
  shoes: number;
  belt: number | null;
  /** Width multipliers: shoulders, waist, hips. */
  shoulders: number;
  waist: number;
  hips: number;
  bust: boolean;
  ponytail: boolean;
  bowTie: boolean;
}

/** Character looks (see docs/CONTENT.md). Unknown avatars fall back to the first. */
export const LOOKS: Record<AvatarId, Look> = {
  walther: {
    skin: 0xe0b48c,
    hair: 0x2a1a10,
    lips: 0xb07060,
    jacket: 0x15151c,
    shirt: 0xf2f2f2,
    legs: 0x121218,
    shoes: 0x050505,
    belt: null,
    shoulders: 1.15,
    waist: 0.95,
    hips: 0.9,
    bust: false,
    ponytail: false,
    bowTie: true,
  },
  ginger: {
    skin: 0xf0c8a0,
    hair: 0xd9531e,
    lips: 0xc01830,
    jacket: 0x1c1c24,
    shirt: null,
    legs: 0x1c1c24,
    shoes: 0x0a0a0a,
    belt: 0xc9a227,
    shoulders: 0.9,
    waist: 0.72,
    hips: 1.45,
    bust: true,
    ponytail: true,
    bowTie: false,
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

function faceDraw(l: Look) {
  return (g: Painter) => {
    g.fill(l.skin);
    g.noise(0.04);
    // Hair line and sideburns.
    g.fill(l.hair, 0, 0, g.w, 8);
    g.fill(l.hair, 0, 8, 3, 8);
    g.fill(l.hair, g.w - 3, 8, 3, 8);
    // Brows, eyes, nose, mouth.
    g.fill(l.hair, 7, 12, 6, 2);
    g.fill(l.hair, 19, 12, 6, 2);
    g.fill(0xffffff, 8, 15, 5, 3);
    g.fill(0xffffff, 19, 15, 5, 3);
    g.fill(0x202830, 10, 15, 2, 3);
    g.fill(0x202830, 21, 15, 2, 3);
    g.fill(l.skin, 15, 17, 2, 5, 0.82);
    g.fill(l.lips, 12, 24, 8, 2);
    g.fill(l.skin, 0, 29, g.w, 3, 0.9);
  };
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
    const torso = joint(pelvis, 0, 0.1, 0);
    const torsoH = H * 0.3;
    const head = joint(torso, 0, torsoH + 0.02, 0);
    const sw = 0.2 * l.shoulders;
    const shoulderL = joint(torso, -sw - 0.06, torsoH - 0.06, 0);
    const shoulderR = joint(torso, sw + 0.06, torsoH - 0.06, 0);
    const upperArm = 0.28;
    const elbowL = joint(shoulderL, 0, -upperArm, 0);
    const elbowR = joint(shoulderR, 0, -upperArm, 0);
    const hw = 0.1 * l.hips;
    const hipL = joint(pelvis, -hw + 0.02, 0, 0);
    const hipR = joint(pelvis, hw - 0.02, 0, 0);
    const thigh = legLen * 0.5;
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

    const add = (parent: THREE.Object3D, draw: (m: ModelBuilder) => void) => {
      const m = new ModelBuilder();
      draw(m);
      parent.add(m.build());
    };
    // Hips and lower torso.
    add(pelvis, (m) => {
      m.c(l.legs, 0, 0.02, 0, 0.36 * l.hips, 0.18, 0.22);
      if (l.belt !== null) m.c(l.belt, 0, 0.1, 0, 0.3 * l.waist + 0.02, 0.04, 0.21);
      // Jacket tails over the hips.
      if (l.shirt !== null) m.c(l.jacket, 0, 0.02, 0.01, 0.38 * l.hips, 0.2, 0.235);
    });
    add(torso, (m) => {
      const waist = 0.3 * l.waist;
      const chest = 0.36 * l.shoulders;
      m.c(l.jacket, 0, torsoH * 0.25, 0, waist, torsoH * 0.5, 0.19);
      m.c(l.jacket, 0, torsoH * 0.72, 0, chest, torsoH * 0.56, 0.22);
      if (l.shirt !== null) {
        m.c(l.shirt, 0, torsoH * 0.6, -0.1, 0.1, torsoH * 0.75, 0.025);
        if (l.bowTie) m.c(0x050505, 0, torsoH - 0.03, -0.115, 0.09, 0.035, 0.02);
      }
      if (l.bust) {
        for (const s of [-1, 1]) m.c(l.jacket, s * 0.07, torsoH * 0.68, -0.12, 0.13, 0.12, 0.1);
      }
      // Neck.
      m.c(l.skin, 0, torsoH + 0.02, 0, 0.08, 0.06, 0.08);
    });
    const face = customTexture(`face:${avatar}`, 32, 32, faceDraw(l));
    add(head, (m) => {
      m.c(l.skin, 0, 0.13, 0, 0.18, 0.22, 0.2);
      m.c(face, 0, 0.13, -0.101, 0.18, 0.22, 0.004, { uv: 'fit' });
      m.c(l.hair, 0, 0.245, 0.01, 0.2, 0.05, 0.22);
      m.c(l.hair, 0, 0.15, 0.1, 0.2, 0.18, 0.04);
      if (l.ponytail) {
        m.c(l.hair, 0, 0.12, 0.15, 0.08, 0.1, 0.08);
        m.c(l.hair, 0, -0.02, 0.17, 0.06, 0.2, 0.06);
      }
    });
    for (const [shoulder, elbow] of [
      [shoulderL, elbowL],
      [shoulderR, elbowR],
    ] as const) {
      add(shoulder, (m) => m.c(l.jacket, 0, -upperArm / 2, 0, 0.1, upperArm + 0.04, 0.11));
      add(elbow, (m) => {
        m.c(l.jacket, 0, -0.12, 0, 0.09, 0.24, 0.1);
        if (l.shirt !== null) m.c(l.shirt, 0, -0.235, 0, 0.085, 0.03, 0.095);
        m.c(l.skin, 0, -0.29, 0, 0.07, 0.09, 0.08);
      });
    }
    for (const [hip, knee] of [
      [hipL, kneeL],
      [hipR, kneeR],
    ] as const) {
      add(hip, (m) =>
        m.c(l.legs, 0, -thigh / 2, 0, 0.15 * Math.max(1, l.hips * 0.85), thigh, 0.16),
      );
      add(knee, (m) => {
        m.c(l.legs, 0, -thigh / 2 + 0.02, 0, 0.12, thigh - 0.04, 0.13);
        m.c(l.shoes, 0, -thigh + 0.03, -0.04, 0.12, 0.07, 0.24);
      });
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
