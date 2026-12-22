import * as THREE from 'three';
import { customTexture } from './textures.ts';

/**
 * Short-lived world effects: muzzle blasts, smoke puffs, impact sparks, and blood pools.
 * Sprites face the camera; everything is additive or alpha-blended quads, cheap on phones.
 */

export const EFFECTS = {
  /** Muzzle blast lifetime and size, metres. */
  blastMs: 110,
  blastSize: 1.4,
  smokeMs: 700,
  smokeSize: 0.45,
  sparkMs: 160,
  sparkSize: 0.45,
  /** Blood pool radius and how long it takes to spread. */
  poolRadius: 0.75,
  poolGrowMs: 1400,
  /** Pools fade after this long (they stay under dropped bags until the bag goes). */
  poolMs: 60_000,
  /** Explosions: core flash, fireballs, smoke and flying sparks. Sizes scale with blast radius. */
  boomMs: 260,
  fireMs: 800,
  boomSmokeMs: 2200,
  debrisMs: 700,
  debrisSpeed: 10,
  gravity: 9,
  scorchMs: 90_000,
  /** Flamethrower: flame balls per shot, how long they take to reach the end. */
  jetFlames: 16,
  jetMs: 450,
  /** Laser and taser bolts. */
  beamMs: 140,
  beamWidth: 0.05,
  /** Blowgun darts fly at this speed, m/s. */
  dartSpeed: 30,
  /** One lick of fire on a burning spy, and a status puff. */
  lickMs: 450,
  lickSize: 0.45,
  puffMs: 900,
  /** Rocket exhaust puffs. */
  trailMs: 900,
  /** Flames spat forward from a muzzle, m/s. */
  muzzleSpit: 9,
  /** Comic sound-effect words: how long they pop for, and their height in metres. */
  wordMs: 750,
  wordSize: 0.55,
  /** Shock ring on the floor under a blast, as a multiple of its radius. */
  ringScale: 3,
  ringMs: 450,
};

/** A comic sound-effect word ("BLAM!") as a texture: chunky letters, ink outline, a burst behind. */
function wordTexture(word: string, fill: string): THREE.Texture {
  return customTexture(`word:${word}:${fill}`, 256, 128, (g) => {
    const c = g.ctx;
    c.translate(128, 64);
    // Jagged burst.
    c.beginPath();
    const spikes = 14;
    for (let i = 0; i <= spikes * 2; i++) {
      const r = i % 2 ? 40 + g.rand() * 8 : 60 + g.rand() * 10;
      const a = (i / (spikes * 2)) * Math.PI * 2;
      c.lineTo(Math.cos(a) * r * 1.9, Math.sin(a) * r);
    }
    c.closePath();
    c.fillStyle = 'rgba(255,255,255,0.92)';
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = '#111';
    c.stroke();
    c.rotate(-0.12);
    const size = Math.min(56, 300 / Math.max(4, word.length));
    c.font = `900 ${size}px Impact, 'Arial Black', sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = 9;
    c.strokeStyle = '#111';
    c.strokeText(word, 0, 2);
    c.fillStyle = fill;
    c.fillText(word, 0, 2);
  });
}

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

function scorchTexture(): THREE.Texture {
  return customTexture('scorch', 64, 64, (g) => {
    const c = g.ctx;
    const grad = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(10,8,6,0.95)');
    grad.addColorStop(0.55, 'rgba(25,20,15,0.75)');
    grad.addColorStop(1, 'rgba(30,25,20,0)');
    c.fillStyle = grad;
    c.fillRect(0, 0, 64, 64);
    // Streaks thrown out from the middle.
    c.strokeStyle = 'rgba(15,12,10,0.7)';
    for (let i = 0; i < 16; i++) {
      const a = g.rand() * Math.PI * 2;
      c.lineWidth = 1 + g.rand() * 2;
      c.beginPath();
      c.moveTo(32 + Math.cos(a) * 14, 32 + Math.sin(a) * 14);
      c.lineTo(32 + Math.cos(a) * (24 + g.rand() * 8), 32 + Math.sin(a) * (24 + g.rand() * 8));
      c.stroke();
    }
  });
}

/** A cobweb: spokes and a spiral, for webbed spies. */
export function webTexture(): THREE.Texture {
  return customTexture('web', 64, 64, (g) => {
    const c = g.ctx;
    c.strokeStyle = 'rgba(245,245,255,0.95)';
    c.lineWidth = 1.5;
    const spokes = 10;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2 + g.rand() * 0.2;
      c.beginPath();
      c.moveTo(32, 32);
      c.lineTo(32 + Math.cos(a) * 31, 32 + Math.sin(a) * 31);
      c.stroke();
    }
    c.lineWidth = 1;
    for (let r = 4; r < 31; r += 4) {
      c.beginPath();
      for (let i = 0; i <= spokes; i++) {
        const a = (i / spokes) * Math.PI * 2;
        const rr = r + (g.rand() - 0.5) * 1.5;
        c.lineTo(32 + Math.cos(a) * rr, 32 + Math.sin(a) * rr);
      }
      c.stroke();
    }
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

type SpriteKind = 'blast' | 'smoke' | 'spark' | 'flame' | 'zap' | 'poison' | 'gas' | 'web';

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
  private mats: Record<SpriteKind | 'blood' | 'scorch', THREE.Material>;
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
      flame: add(glowTexture('flame', 'rgba(255,240,170,1)', 'rgba(255,120,20,0.85)')),
      zap: add(glowTexture('zap', 'rgba(230,245,255,1)', 'rgba(80,160,255,0.85)')),
      poison: add(glowTexture('poison', 'rgba(220,255,200,1)', 'rgba(60,200,60,0.8)')),
      smoke: new THREE.MeshBasicMaterial({
        map: glowTexture('smoke', 'rgba(200,200,200,0.55)', 'rgba(160,160,160,0.3)'),
        transparent: true,
        depthWrite: false,
      }),
      gas: new THREE.MeshBasicMaterial({
        map: glowTexture('gas', 'rgba(150,190,60,0.6)', 'rgba(120,160,40,0.35)'),
        transparent: true,
        depthWrite: false,
      }),
      web: new THREE.MeshBasicMaterial({
        map: webTexture(),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      scorch: new THREE.MeshBasicMaterial({
        map: scorchTexture(),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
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

  private sprite(kind: SpriteKind, pos: THREE.Vector3, size: number): THREE.Mesh {
    const m = new THREE.Mesh(this.quad, (this.mats[kind] as THREE.MeshBasicMaterial).clone());
    m.position.copy(pos);
    m.scale.setScalar(size);
    m.userData.spin = Math.random() * Math.PI * 2;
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
    for (let i = 0; i < 3; i++)
      this.particle(
        'flame',
        at.clone(),
        dir.clone().multiplyScalar(EFFECTS.muzzleSpit * (0.6 + i * 0.3)),
        0.35 - i * 0.07,
        EFFECTS.blastMs * 1.4,
        0.6,
      );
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
    for (let i = 0; i < 6; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random(), Math.random() - 0.5)
        .normalize()
        .multiplyScalar(3 + Math.random() * 3);
      this.particle('spark', at.clone(), v, 0.12, EFFECTS.sparkMs * 2.5, 0.5, EFFECTS.gravity);
    }
    this.particle('smoke', at.clone(), new THREE.Vector3(0, 0.3, 0), 0.25, 600, 2.5, 0, 0.7);
    const s = this.sprite('spark', at, EFFECTS.sparkSize);
    this.add(s, EFFECTS.sparkMs, (t) => {
      (s.material as THREE.MeshBasicMaterial).opacity = 1 - t;
      s.scale.setScalar(EFFECTS.sparkSize * (1 - t * 0.5));
    });
  }

  /** A comic sound-effect word popping up at `at`. */
  word(text: string, at: THREE.Vector3, fill = '#ffd000', scale = 1): void {
    const m = new THREE.Mesh(
      this.quad,
      new THREE.MeshBasicMaterial({
        map: wordTexture(text, fill),
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    );
    m.renderOrder = 10;
    m.position.copy(at);
    m.userData.billboard = true;
    this.group.add(m);
    const size = EFFECTS.wordSize * scale;
    this.add(m, EFFECTS.wordMs, (t) => {
      // Pop in big, settle, then fade and drift up.
      const pop = t < 0.15 ? 0.4 + (t / 0.15) * 0.8 : 1.2 - Math.min(0.2, (t - 0.15) * 0.5);
      m.scale.set(size * 2 * pop, size * pop, 1);
      m.position.y = at.y + t * 0.3;
      (m.material as THREE.MeshBasicMaterial).opacity = t > 0.7 ? (1 - t) / 0.3 : 1;
    });
  }

  /** A short-lived sprite that drifts by `vel` (m/s), with gravity `fall`, growing and fading. */
  private particle(
    kind: SpriteKind,
    at: THREE.Vector3,
    vel: THREE.Vector3,
    size: number,
    life: number,
    grow = 1,
    fall = 0,
    opacity = 1,
  ): void {
    const m = this.sprite(kind, at, size);
    const start = at.clone();
    const secs = life / 1000;
    this.add(m, life, (t) => {
      const s = t * secs;
      m.position.copy(start).addScaledVector(vel, s);
      m.position.y -= 0.5 * fall * s * s;
      m.scale.setScalar(size * (1 + t * (grow - 1)));
      (m.material as THREE.MeshBasicMaterial).opacity = opacity * (1 - t);
    });
  }

  /** A blast of radius `radius` at `at`, with a scorch mark on the floor at `floorY`. */
  explosion(at: THREE.Vector3, radius: number, floorY: number): void {
    const r = Math.max(0.6, radius);
    const core = this.sprite('blast', at, r * 1.8);
    this.add(core, EFFECTS.boomMs, (t) => {
      core.scale.setScalar(r * (1.8 + t * 2));
      (core.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    });
    const rand = () =>
      new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
    for (let i = 0; i < 18; i++) {
      const off = rand().multiplyScalar(r * 0.9);
      this.particle(
        'flame',
        at.clone().add(off),
        off.clone().multiplyScalar(3.5),
        r * 0.75,
        EFFECTS.fireMs * (0.7 + Math.random() * 0.5),
        2,
      );
    }
    for (let i = 0; i < 7; i++) {
      const off = rand().multiplyScalar(r * 0.7);
      const up = new THREE.Vector3(off.x * 0.4, 0.5 + Math.random() * 0.4, off.z * 0.4);
      this.particle(
        'smoke',
        at.clone().add(off),
        up,
        r * 0.8,
        EFFECTS.boomSmokeMs * (0.7 + Math.random() * 0.4),
        2.5,
        0,
        0.9,
      );
    }
    for (let i = 0; i < 14; i++) {
      const v = rand()
        .normalize()
        .multiplyScalar(EFFECTS.debrisSpeed * (0.5 + Math.random() * 0.5));
      v.y = Math.abs(v.y) + 1.5;
      this.particle('spark', at.clone(), v, 0.18, EFFECTS.debrisMs, 0.5, EFFECTS.gravity);
    }
    // Shock ring racing out across the floor.
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1, 32),
      new THREE.MeshBasicMaterial({
        color: 0xfff0c0,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(at.x, floorY + 0.05, at.z);
    this.group.add(ring);
    this.add(ring, EFFECTS.ringMs, (t) => {
      ring.scale.setScalar(0.2 + r * EFFECTS.ringScale * Math.sqrt(t));
      (ring.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    });
    this.word('KA-BOOM!', at.clone().add(new THREE.Vector3(0, r * 0.6, 0)), '#ffd000', 2.2);
    const scorch = new THREE.Mesh(this.quad, (this.mats.scorch as THREE.MeshBasicMaterial).clone());
    scorch.rotation.x = -Math.PI / 2;
    scorch.rotation.z = Math.random() * Math.PI * 2;
    scorch.position.set(at.x, floorY + 0.012, at.z);
    scorch.scale.setScalar(r * 1.6);
    this.group.add(scorch);
    this.add(scorch, EFFECTS.scorchMs, (t) => {
      (scorch.material as THREE.MeshBasicMaterial).opacity = t > 0.9 ? (1 - t) * 10 : 1;
    });
  }

  /** A flamethrower jet from `from` to `to`. */
  flameJet(from: THREE.Vector3, to: THREE.Vector3): void {
    const dir = to.clone().sub(from);
    const len = dir.length();
    dir.normalize();
    const start = from.clone().addScaledVector(dir, 0.4);
    for (let i = 0; i < EFFECTS.jetFlames; i++) {
      const spread = new THREE.Vector3(
        Math.random() - 0.5,
        Math.random() * 0.6,
        Math.random() - 0.5,
      );
      const vel = dir
        .clone()
        .multiplyScalar(len / (EFFECTS.jetMs / 1000))
        .addScaledVector(spread, 1.2);
      const at = start.clone().addScaledVector(dir, (i / EFFECTS.jetFlames) * 0.4);
      this.particle('flame', at, vel, 0.25, EFFECTS.jetMs * (0.8 + Math.random() * 0.4), 4);
    }
  }

  /** A fart gun's green gust rolling out towards `to`. */
  gasJet(from: THREE.Vector3, to: THREE.Vector3): void {
    const dir = to.clone().sub(from);
    const len = dir.length();
    dir.normalize();
    for (let i = 0; i < 6; i++) {
      const spread = new THREE.Vector3(
        Math.random() - 0.5,
        Math.random() * 0.3,
        Math.random() - 0.5,
      );
      const vel = dir.clone().multiplyScalar((len / (EFFECTS.jetMs * 3)) * 1000 * (0.5 + i / 8));
      vel.addScaledVector(spread, 0.5);
      this.particle(
        'gas',
        from.clone().addScaledVector(dir, 0.4),
        vel,
        0.4,
        EFFECTS.jetMs * 3,
        3,
        0,
        0.9,
      );
    }
  }

  /** A laser bolt (red) or taser zap (blue, jagged) from `from` to `to`. */
  bolt(from: THREE.Vector3, to: THREE.Vector3, kind: 'laser' | 'taser'): void {
    const pts: THREE.Vector3[] = [];
    if (kind === 'laser') pts.push(from, to);
    else {
      const n = 10;
      for (let i = 0; i <= n; i++) {
        const p = from.clone().lerp(to, i / n);
        if (i > 0 && i < n)
          p.add(
            new THREE.Vector3(
              Math.random() - 0.5,
              Math.random() - 0.5,
              Math.random() - 0.5,
            ).multiplyScalar(0.18),
          );
        pts.push(p);
      }
    }
    const color = kind === 'laser' ? 0xff2040 : 0x80c0ff;
    const group = new THREE.Group();
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const len = a.distanceTo(b);
      const w = kind === 'laser' ? EFFECTS.beamWidth : EFFECTS.beamWidth * 0.5;
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(w, w, len, 5, 1, true),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      seg.position.copy(a).lerp(b, 0.5);
      seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      group.add(seg);
    }
    this.group.add(group);
    this.add(group, EFFECTS.beamMs, (t) => {
      for (const c of group.children)
        ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - t;
    });
    this.particle(
      kind === 'laser' ? 'flame' : 'zap',
      to.clone(),
      new THREE.Vector3(),
      0.5,
      EFFECTS.beamMs * 2,
      1.5,
    );
  }

  /** A poison dart flying from `from` to `to`. */
  dart(from: THREE.Vector3, to: THREE.Vector3): void {
    const dir = to.clone().sub(from);
    const len = dir.length();
    const life = Math.max(60, (len / EFFECTS.dartSpeed) * 1000);
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.16, 4),
      new THREE.MeshBasicMaterial({ color: 0x6a8a3a, transparent: true }),
    );
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    this.group.add(m);
    this.add(m, life, (t) => m.position.copy(from).lerp(to, t));
  }

  /** One lick of flame rising from a burning spy. */
  lick(at: THREE.Vector3): void {
    const up = new THREE.Vector3(
      (Math.random() - 0.5) * 0.3,
      1 + Math.random() * 0.6,
      (Math.random() - 0.5) * 0.3,
    );
    this.particle(
      'flame',
      at,
      up,
      EFFECTS.lickSize * (0.6 + Math.random() * 0.6),
      EFFECTS.lickMs,
      0.4,
    );
  }

  /** A status puff: blue sparks (stunned), green bubbles (poisoned) or a gas wisp (woozy). */
  puff(at: THREE.Vector3, kind: 'zap' | 'poison' | 'gas'): void {
    const vel =
      kind === 'zap'
        ? new THREE.Vector3(
            Math.random() - 0.5,
            Math.random() - 0.5,
            Math.random() - 0.5,
          ).multiplyScalar(1.5)
        : new THREE.Vector3((Math.random() - 0.5) * 0.2, 0.4, (Math.random() - 0.5) * 0.2);
    const size = kind === 'zap' ? 0.15 : kind === 'poison' ? 0.12 : 0.45;
    this.particle(
      kind,
      at,
      vel,
      size,
      kind === 'zap' ? EFFECTS.puffMs / 3 : EFFECTS.puffMs,
      kind === 'gas' ? 2 : 1,
    );
  }

  /** Rocket exhaust: a flame flicker and a puff of smoke left hanging behind it. */
  exhaust(at: THREE.Vector3): void {
    this.particle('flame', at, new THREE.Vector3(), 0.3, 90, 0.5);
    this.particle('smoke', at, new THREE.Vector3(0, 0.15, 0), 0.25, EFFECTS.trailMs, 3, 0, 0.8);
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
        l.obj.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          (m.material as THREE.Material).dispose();
          if (m.geometry !== this.quad) m.geometry.dispose();
        });
        for (const [k, p] of this.pools) if (p === l) this.pools.delete(k);
        return false;
      }
      l.update(t);
      if (l.obj.userData.billboard) {
        const z = (l.obj.userData.spin as number | undefined) ?? 0;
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
