import * as THREE from 'three';
import type { ChickenState, HazardState, ProjectileState, Vec3 } from '@spycraft/shared';
import type { Effects } from './effects.ts';
import { webTexture } from './effects.ts';
import { propModel, rocketModel } from './props.ts';
import { at, blob, limb, roundedBox, shaded } from './shapes.ts';

/** Looks for things that move or linger: rockets, webs, eggs, gas clouds and chickens. */
const LOOK = {
  web: 0xf2f2f8,
  egg: 0xf4ead0,
  /** Gas cloud: how many puffs make one, and how fast they swirl (rad/s). */
  gasPuffs: 7,
  gasSwirl: 0.6,
  gasOpacity: 0.5,
  chickenBody: 0xf8f6ee,
  chickenComb: 0xd02020,
  chickenBeak: 0xf0b020,
  chickenLegs: 0xe0a020,
  /** Chicken waddle: bob height (m), step speed (rad/s), leg swing and head peck (rad). */
  bob: 0.03,
  bobSpeed: 18,
  legSwing: 0.6,
  peck: 0.25,
  /** Rocket exhaust puff interval, ms. */
  exhaustMs: 35,
  /** Eggs tumble this fast, rad/s. */
  eggSpin: 9,
};

interface Moving {
  obj: THREE.Object3D;
  from: Vec3;
  vel: Vec3;
  at: number;
  kind: ProjectileState['kind'];
  puff: number;
}

interface ChickenView {
  root: THREE.Group;
  legs: THREE.Object3D[];
  head: THREE.Object3D;
  phase: number;
  /** Height of the ground under it, from the last snapshot. */
  y: number;
}

function chickenModel(): ChickenView {
  const root = new THREE.Group();
  const body = shaded(blob(0.15, 0.13, 0.2, 10, 7), LOOK.chickenBody);
  root.add(at(body, 0, 0.24, 0));
  // Tail feathers sticking up at the back.
  root.add(at(shaded(blob(0.06, 0.1, 0.04, 6, 4), LOOK.chickenBody), 0, 0.34, 0.17, -0.5));
  // Wings.
  for (const s of [-1, 1])
    root.add(at(shaded(blob(0.03, 0.08, 0.13, 6, 4), 0xe8e4d8), s * 0.14, 0.25, 0.02));
  const head = new THREE.Group();
  head.position.set(0, 0.36, -0.14);
  head.add(at(shaded(blob(0.07, 0.08, 0.07, 8, 6), LOOK.chickenBody), 0, 0.06, -0.03));
  head.add(at(shaded(roundedBox(0.025, 0.07, 0.09, 0.012, 1), LOOK.chickenComb), 0, 0.15, -0.03));
  head.add(at(shaded(limb(0.022, 0.003, 0.06, 6), LOOK.chickenBeak), 0, 0.06, -0.1, -Math.PI / 2));
  head.add(at(shaded(blob(0.015, 0.025, 0.012, 5, 4), LOOK.chickenComb), 0, 0.01, -0.09));
  for (const s of [-1, 1])
    head.add(at(shaded(blob(0.012, 0.012, 0.012, 5, 4), 0x111111), s * 0.05, 0.08, -0.07));
  root.add(head);
  const legs: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(s * 0.06, 0.14, 0);
    leg.add(shaded(limb(0.012, 0.01, 0.13, 5), LOOK.chickenLegs));
    leg.add(at(shaded(roundedBox(0.05, 0.01, 0.07, 0.004, 1), LOOK.chickenLegs), 0, -0.135, -0.02));
    root.add(leg);
    legs.push(leg);
  }
  return { root, legs, head, phase: Math.random() * Math.PI * 2, y: 0 };
}

export class Movers {
  readonly group = new THREE.Group();
  private shots = new Map<number, Moving>();
  private hazards = new Map<number, THREE.Group>();
  private chickens = new Map<number, ChickenView>();
  private webMat = new THREE.MeshBasicMaterial({
    map: webTexture(),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  private gasMat = new THREE.MeshBasicMaterial({
    map: gasTexture(),
    transparent: true,
    depthWrite: false,
    opacity: LOOK.gasOpacity,
  });
  private quad = new THREE.PlaneGeometry(1, 1);
  private camera: THREE.Camera | null = null;

  constructor(private effects: Effects) {}

  private sync<T extends { id: number }, O>(
    map: Map<number, O>,
    list: readonly T[],
    make: (x: T) => O,
    root: (o: O) => THREE.Object3D,
    update: (o: O, x: T) => void,
  ): void {
    const seen = new Set<number>();
    for (const x of list) {
      seen.add(x.id);
      let o = map.get(x.id);
      if (!o) {
        o = make(x);
        map.set(x.id, o);
        this.group.add(root(o));
      }
      update(o, x);
    }
    for (const [id, o] of map) {
      if (seen.has(id)) continue;
      this.group.remove(root(o));
      map.delete(id);
    }
  }

  setProjectiles(list: readonly ProjectileState[], now: number): void {
    this.sync(
      this.shots,
      list,
      (p): Moving => {
        let obj: THREE.Object3D;
        if (p.kind === 'rocket') obj = rocketModel();
        else if (p.kind === 'proxMine') {
          obj = propModel('proxMine');
          obj.scale.setScalar(1.5);
        } else if (p.kind === 'web') {
          const g = new THREE.Group();
          g.add(shaded(blob(0.07, 0.07, 0.07, 8, 6), LOOK.web));
          const m = new THREE.Mesh(this.quad, this.webMat);
          m.scale.setScalar(0.35);
          m.userData.billboard = true;
          g.add(m);
          obj = g;
        } else obj = shaded(blob(0.06, 0.08, 0.06, 8, 6), LOOK.egg);
        return { obj, from: p.pos, vel: p.vel, at: now, kind: p.kind, puff: 0 };
      },
      (m) => m.obj,
      (m, p) => {
        m.from = p.pos;
        m.vel = p.vel;
        m.at = now;
      },
    );
  }

  setHazards(list: readonly HazardState[]): void {
    this.sync(
      this.hazards,
      list,
      (h) => {
        const g = new THREE.Group();
        if (h.kind === 'gas') {
          // A lumpy cloud of puffs around head height, swirling slowly.
          for (let i = 0; i < LOOK.gasPuffs; i++) {
            const m = new THREE.Mesh(this.quad, this.gasMat);
            const a = (i / LOOK.gasPuffs) * Math.PI * 2;
            const d = h.radius * (i === 0 ? 0 : 0.55);
            m.userData = { a, d, y: 0.6 + (i % 3) * 0.45, billboard: true };
            m.scale.setScalar(h.radius * 1.3);
            g.add(m);
          }
        } else {
          const m = new THREE.Mesh(this.quad, this.webMat);
          m.rotation.x = -Math.PI / 2;
          m.scale.setScalar(h.radius * 2.2);
          m.position.y = 0.02;
          g.add(m);
        }
        return g;
      },
      (g) => g,
      (g, h) => g.position.set(h.pos.x, h.pos.y, h.pos.z),
    );
  }

  setChickens(list: readonly ChickenState[]): void {
    this.sync(
      this.chickens,
      list,
      () => chickenModel(),
      (c) => c.root,
      (c, s) => {
        const moved = Math.hypot(s.pos.x - c.root.position.x, s.pos.z - c.root.position.z);
        c.root.position.set(s.pos.x, s.pos.y, s.pos.z);
        c.y = s.pos.y;
        c.root.rotation.y = s.yaw;
        if (moved > 0.001) c.phase += moved * LOOK.bobSpeed;
      },
    );
  }

  /** Moves shots along their velocity between snapshots and animates what lingers. */
  tick(now: number, camera?: THREE.Camera): void {
    if (camera) this.camera = camera;
    const sec = now / 1000;
    for (const s of this.shots.values()) {
      const dt = (now - s.at) / 1000;
      const p = s.obj.position;
      p.set(s.from.x + s.vel.x * dt, s.from.y + s.vel.y * dt, s.from.z + s.vel.z * dt);
      if (s.kind === 'rocket') {
        s.obj.lookAt(p.x - s.vel.x, p.y - s.vel.y, p.z - s.vel.z);
        if (now - s.puff > LOOK.exhaustMs) {
          s.puff = now;
          const back = new THREE.Vector3(s.vel.x, s.vel.y, s.vel.z).normalize();
          this.effects.exhaust(p.clone().addScaledVector(back, -0.4));
        }
      } else if (s.kind === 'egg') {
        s.obj.rotation.set(sec * LOOK.eggSpin, 0, sec * LOOK.eggSpin * 0.7);
      }
    }
    for (const g of this.hazards.values()) {
      for (const m of g.children) {
        const u = m.userData as { a?: number; d: number; y: number; billboard?: boolean };
        if (u.a === undefined) continue;
        const a = u.a + sec * LOOK.gasSwirl;
        m.position.set(Math.cos(a) * u.d, u.y + Math.sin(sec + u.a) * 0.08, Math.sin(a) * u.d);
      }
    }
    for (const c of this.chickens.values()) {
      const t = c.phase;
      c.legs[0]!.rotation.x = Math.sin(t) * LOOK.legSwing;
      c.legs[1]!.rotation.x = -Math.sin(t) * LOOK.legSwing;
      c.root.position.y = c.y + Math.abs(Math.sin(t)) * LOOK.bob;
      c.head.rotation.x = Math.max(0, Math.sin(sec * 3 + c.phase * 0.1)) * LOOK.peck;
    }
    if (this.camera) {
      const q = this.camera.quaternion;
      this.group.traverse((o) => {
        // Billboards sit in groups that never rotate, so the camera's turn is enough.
        if (o.userData.billboard) o.quaternion.copy(q);
      });
    }
  }

  /** Forgets everything, for a new building. */
  clear(): void {
    this.group.clear();
    this.shots.clear();
    this.hazards.clear();
    this.chickens.clear();
  }
}

function gasTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  // Lumpy green-brown blob.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const x = 32 + Math.cos(a) * 10;
    const y = 32 + Math.sin(a) * 10;
    const grad = g.createRadialGradient(x, y, 0, x, y, 18);
    grad.addColorStop(0, 'rgba(150,180,60,0.55)');
    grad.addColorStop(1, 'rgba(120,150,40,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
