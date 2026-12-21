import * as THREE from 'three';
import { customTexture } from './textures.ts';

/**
 * Short-lived world effects: muzzle blasts, smoke puffs, impact sparks, and blood pools.
 * Sprites face the camera; everything is additive or alpha-blended quads, cheap on phones.
 */

export const EFFECTS = {
  /** Muzzle blast lifetime and size, metres. */
  blastMs: 90,
  blastSize: 0.95,
  smokeMs: 700,
  smokeSize: 0.45,
  sparkMs: 160,
  sparkSize: 0.35,
  /** Blood pool radius and how long it takes to spread. */
  poolRadius: 0.75,
  poolGrowMs: 1400,
  /** Pools fade after this long (they stay under dropped bags until the bag goes). */
  poolMs: 60_000,
};

function glowTexture(key: string, inner: string, mid: string): THREE.Texture {
  return customTexture(key, 32, 32, (g) => {
    const grad = g.ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, inner);
    grad.addColorStop(0.35, mid);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.ctx.fillStyle = grad;
    g.ctx.fillRect(0, 0, 32, 32);
  });
}

/** A spiky starburst for muzzle blasts. */
export function blastTexture(): THREE.Texture {
  return customTexture('blast', 64, 64, (g) => {
    const c = g.ctx;
    c.translate(32, 32);
    const spikes = 9;
    c.beginPath();
    for (let i = 0; i <= spikes * 2; i++) {
      const r = i % 2 ? 9 + g.rand() * 4 : 22 + g.rand() * 10;
      const a = (i / (spikes * 2)) * Math.PI * 2;
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const grad = c.createRadialGradient(0, 0, 0, 0, 0, 30);
    grad.addColorStop(0, 'rgba(255,255,235,1)');
    grad.addColorStop(0.3, 'rgba(255,220,90,1)');
    grad.addColorStop(0.7, 'rgba(255,110,20,0.9)');
    grad.addColorStop(1, 'rgba(200,40,0,0)');
    c.fillStyle = grad;
    c.fill();
  });
}

function bloodTexture(): THREE.Texture {
  return customTexture('blood', 64, 64, (g) => {
    const c = g.ctx;
    c.fillStyle = 'rgba(110,0,6,0.95)';
    // A lumpy puddle: overlapping blobs.
    for (let i = 0; i < 14; i++) {
      const a = g.rand() * Math.PI * 2;
      const d = g.rand() * 14;
      const r = 6 + g.rand() * 10;
      c.beginPath();
      c.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, r, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = 'rgba(150,10,14,0.9)';
    c.beginPath();
    c.arc(30, 30, 9, 0, Math.PI * 2);
    c.fill();
    // Spatters.
    c.fillStyle = 'rgba(110,0,6,0.9)';
    for (let i = 0; i < 10; i++) {
      const a = g.rand() * Math.PI * 2;
      const d = 24 + g.rand() * 6;
      c.beginPath();
      c.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, 1 + g.rand() * 2, 0, Math.PI * 2);
      c.fill();
    }
  });
}

interface Live {
  obj: THREE.Object3D;
  born: number;
  life: number;
  update: (t: number) => void;
}

export class Effects {
  readonly group = new THREE.Group();
  private live: Live[] = [];
  private pools = new Map<string, Live>();
  private mats: Record<'blast' | 'smoke' | 'spark' | 'blood', THREE.Material>;
  private quad = new THREE.PlaneGeometry(1, 1);

  constructor() {
    const add = (map: THREE.Texture) =>
      new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
    this.mats = {
      blast: add(blastTexture()),
      spark: add(glowTexture('spark', 'rgba(255,255,220,1)', 'rgba(255,200,80,0.8)')),
      smoke: new THREE.MeshBasicMaterial({
        map: glowTexture('smoke', 'rgba(200,200,200,0.55)', 'rgba(160,160,160,0.3)'),
        transparent: true,
        depthWrite: false,
      }),
      blood: new THREE.MeshBasicMaterial({
        map: bloodTexture(),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    };
  }

  private sprite(kind: 'blast' | 'smoke' | 'spark', pos: THREE.Vector3, size: number): THREE.Mesh {
    const m = new THREE.Mesh(this.quad, (this.mats[kind] as THREE.MeshBasicMaterial).clone());
    m.position.copy(pos);
    m.scale.setScalar(size);
    m.rotation.z = Math.random() * Math.PI * 2;
    m.userData.billboard = true;
    this.group.add(m);
    return m;
  }

  /** A gun going off at `from`, pointing toward `to`. */
  muzzleBlast(from: THREE.Vector3, to: THREE.Vector3): void {
    const dir = to.clone().sub(from).normalize();
    const at = from.clone().addScaledVector(dir, 0.45);
    const blast = this.sprite('blast', at, EFFECTS.blastSize);
    this.add(blast, EFFECTS.blastMs, (t) => {
      blast.scale.setScalar(EFFECTS.blastSize * (0.7 + t * 0.6));
      (blast.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    });
    const smoke = this.sprite('smoke', at.clone().addScaledVector(dir, 0.1), EFFECTS.smokeSize);
    const drift = dir
      .clone()
      .multiplyScalar(0.3)
      .add(new THREE.Vector3(0, 0.4, 0));
    const start = smoke.position.clone();
    this.add(smoke, EFFECTS.smokeMs, (t) => {
      smoke.position.copy(start).addScaledVector(drift, t);
      smoke.scale.setScalar(EFFECTS.smokeSize * (1 + t * 1.5));
      (smoke.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - t);
    });
  }

  /** Sparks where a shot ended. */
  impact(at: THREE.Vector3): void {
    const s = this.sprite('spark', at, EFFECTS.sparkSize);
    this.add(s, EFFECTS.sparkMs, (t) => {
      (s.material as THREE.MeshBasicMaterial).opacity = 1 - t;
      s.scale.setScalar(EFFECTS.sparkSize * (1 - t * 0.5));
    });
  }

  /** A pool of blood spreading on the floor at `at`. Keyed so it is only made once. */
  bloodPool(key: string, at: THREE.Vector3): void {
    if (this.pools.has(key)) return;
    const m = new THREE.Mesh(this.quad, (this.mats.blood as THREE.MeshBasicMaterial).clone());
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.random() * Math.PI * 2;
    m.position.set(at.x, at.y + 0.015, at.z);
    m.scale.setScalar(0.01);
    this.group.add(m);
    const live = this.add(m, EFFECTS.poolMs, (t) => {
      const grow = Math.min(1, (t * EFFECTS.poolMs) / EFFECTS.poolGrowMs);
      m.scale.setScalar(EFFECTS.poolRadius * 2 * Math.sqrt(grow));
      (m.material as THREE.MeshBasicMaterial).opacity = t > 0.9 ? (1 - t) * 10 : 1;
    });
    this.pools.set(key, live);
  }

  private add(obj: THREE.Object3D, life: number, update: (t: number) => void): Live {
    const l = { obj, born: performance.now(), life, update };
    this.live.push(l);
    update(0);
    return l;
  }

  update(now: number, camera: THREE.Camera): void {
    this.live = this.live.filter((l) => {
      const t = (now - l.born) / l.life;
      if (t >= 1) {
        this.group.remove(l.obj);
        const m = l.obj as THREE.Mesh;
        (m.material as THREE.Material).dispose();
        for (const [k, p] of this.pools) if (p === l) this.pools.delete(k);
        return false;
      }
      l.update(t);
      if (l.obj.userData.billboard) {
        const z = l.obj.rotation.z;
        l.obj.quaternion.copy(camera.quaternion);
        l.obj.rotateZ(z);
      }
      return true;
    });
  }

  clear(): void {
    for (const l of this.live) this.group.remove(l.obj);
    this.live = [];
    this.pools.clear();
  }
}
