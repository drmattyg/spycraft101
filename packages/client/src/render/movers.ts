import * as THREE from 'three';
import type { ChickenState, HazardState, ProjectileState, Vec3 } from '@spycraft/shared';

/** Placeholder looks for things that move or linger: rockets, webs, eggs, gas clouds and chickens. */
const LOOK = {
  rocket: 0x404848,
  web: 0xf2f2f8,
  egg: 0xf4ead0,
  gas: 0x9ab040,
  gasOpacity: 0.35,
  chickenBody: 0xf8f8f0,
  chickenComb: 0xd02020,
  chickenBeak: 0xf0b020,
  /** Chicken waddle: bob height (m) and speed (rad/s). */
  bob: 0.03,
  bobSpeed: 18,
};

interface Moving {
  obj: THREE.Object3D;
  from: Vec3;
  vel: Vec3;
  at: number;
}

export class Movers {
  readonly group = new THREE.Group();
  private shots = new Map<number, Moving>();
  private shotMeshes = new Map<number, THREE.Mesh>();
  private hazards = new Map<number, THREE.Mesh>();
  private chickens = new Map<number, THREE.Group>();
  private mats = new Map<string, THREE.Material>();

  private mat(color: number, opacity = 1): THREE.Material {
    const key = `${color}:${opacity}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity });
      if (opacity < 1) m.depthWrite = false;
      this.mats.set(key, m);
    }
    return m;
  }

  private sync<T extends { id: number }, O extends THREE.Object3D>(
    map: Map<number, O>,
    list: readonly T[],
    make: (x: T) => O,
    update: (o: O, x: T) => void,
  ): void {
    const seen = new Set<number>();
    for (const x of list) {
      seen.add(x.id);
      let o = map.get(x.id);
      if (!o) {
        o = make(x);
        map.set(x.id, o);
        this.group.add(o);
      }
      update(o, x);
    }
    for (const [id, o] of map) {
      if (seen.has(id)) continue;
      this.group.remove(o);
      map.delete(id);
    }
  }

  setProjectiles(list: readonly ProjectileState[], now: number): void {
    this.sync(
      this.shotMeshes,
      list,
      (p) => {
        if (p.kind === 'rocket') {
          return new THREE.Mesh(
            new THREE.CylinderGeometry(0.06, 0.08, 0.5, 6),
            this.mat(LOOK.rocket),
          );
        }
        const web = p.kind === 'web';
        const m = new THREE.Mesh(
          new THREE.SphereGeometry(web ? 0.12 : 0.09, 8, 6),
          this.mat(web ? LOOK.web : LOOK.egg),
        );
        if (!web) m.scale.set(1, 1.3, 1);
        return m;
      },
      (m, p) => {
        this.shots.set(p.id, { obj: m, from: p.pos, vel: p.vel, at: now });
        if (p.kind === 'rocket') {
          m.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            new THREE.Vector3(p.vel.x, p.vel.y, p.vel.z).normalize(),
          );
        }
      },
    );
    for (const id of [...this.shots.keys()]) if (!this.shotMeshes.has(id)) this.shots.delete(id);
  }

  setHazards(list: readonly HazardState[]): void {
    this.sync(
      this.hazards,
      list,
      (h) => {
        if (h.kind === 'gas') {
          const m = new THREE.Mesh(
            new THREE.SphereGeometry(h.radius, 12, 8),
            this.mat(LOOK.gas, LOOK.gasOpacity),
          );
          m.scale.y = 0.6;
          return m;
        }
        const m = new THREE.Mesh(new THREE.CircleGeometry(h.radius, 12), this.mat(LOOK.web, 0.8));
        m.rotation.x = -Math.PI / 2;
        return m;
      },
      (m, h) => m.position.set(h.pos.x, h.pos.y + (h.kind === 'gas' ? 1 : 0.02), h.pos.z),
    );
  }

  setChickens(list: readonly ChickenState[], now: number): void {
    this.sync(
      this.chickens,
      list,
      () => {
        const g = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(0.3, 0.25, 0.4),
          this.mat(LOOK.chickenBody),
        );
        body.position.y = 0.2;
        const head = new THREE.Mesh(
          new THREE.BoxGeometry(0.15, 0.15, 0.15),
          this.mat(LOOK.chickenBody),
        );
        head.position.set(0, 0.38, -0.2);
        const comb = new THREE.Mesh(
          new THREE.BoxGeometry(0.04, 0.07, 0.1),
          this.mat(LOOK.chickenComb),
        );
        comb.position.set(0, 0.48, -0.2);
        const beak = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, 0.04, 0.07),
          this.mat(LOOK.chickenBeak),
        );
        beak.position.set(0, 0.37, -0.3);
        g.add(body, head, comb, beak);
        return g;
      },
      (g, c) => {
        g.position.set(
          c.pos.x,
          c.pos.y + Math.abs(Math.sin((now / 1000) * LOOK.bobSpeed)) * LOOK.bob,
          c.pos.z,
        );
        g.rotation.y = c.yaw;
      },
    );
  }

  /** Move shots along their velocity between snapshots. */
  tick(now: number): void {
    for (const s of this.shots.values()) {
      const dt = (now - s.at) / 1000;
      s.obj.position.set(s.from.x + s.vel.x * dt, s.from.y + s.vel.y * dt, s.from.z + s.vel.z * dt);
    }
  }
}
