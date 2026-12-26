import * as THREE from 'three';
import { LitMeshBuilder } from './lit-mesh.ts';
import { AvatarRig, GAME_ART_STYLE } from './avatars.ts';
import { InkPass } from './ink.ts';
import { buildFurniture, FURNITURE_ANIM, fillTray, type FurnitureView } from './furniture.ts';
import { itemModel } from './models.ts';
import { buildRoomShells, flatLight, MeshSet, roomLight, texturedMaterial } from './rooms.ts';
import { StaticTexture } from './textures.ts';
import { Effects, webTexture } from './effects.ts';
import { Movers } from './movers.ts';
import { blinkTraps, trapModel } from './props.ts';
import { buildViewModel, FIST_Z, muzzleFlash, type ViewModel } from './viewmodels.ts';
import {
  type AvatarId,
  ROOF_INDEX,
  TUNING,
  type Aabb,
  type Building,
  type DoorInfo,
  type EntityState,
  type ItemKind,
  type OpenContainerState,
  type EffectTimes,
  roomAt,
  type TrapState,
  containerItemSpot,
  type Vec3,
  type WeaponKind,
} from '@spycraft/shared';

/** Vertical resolution the scene renders at before being scaled up, for the retro look. */
const INTERNAL_LINES = 480;
const COLORS = {
  sky: 0x24324a,
  helipad: 0x3a3a40,
  helicopter: 0x3d5a3d,
  dark: 0x0b0b10,
};

function boxMesh(b: Aabb, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z),
    material,
  );
  mesh.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
  return mesh;
}

/** First-person weapon animation tuning. */
const VIEW = {
  fov: 60,
  flashMs: 80,
  /** Fraction of recoil left after one 60 Hz frame. */
  recoilDecay: 0.82,
  kick: 0.07,
  kickTilt: 0.22,
  punch: 0.18,
  bob: 0.012,
  /** Bob phase per metre walked. */
  bobStride: 2.6,
};

/** Your own view when killed: drops to the floor and rolls onto its side. */
const DEATH_CAM = { fall: 0.6, floorEye: 0.25, roll: 1.25, pitch: 0.25 };

/** View shake from blasts (metres of jitter at point blank, fading out by `boomRange`) and stuns. */
const SHAKE = { boom: 0.25, boomRange: 12, stunned: 0.04, decay: 0.9 };
/** Rapid fire shows its word at most this often, ms. */
const WORD_GAP_MS = 600;
/** Anvil traps: a shelf above the door on each side, and the anvil's size on it. */
const ANVIL = { shelfDepth: 0.3, shelfWidth: 0.6, lift: 0.12, scale: 1.5 };

/** Comic sound-effect words for each gun: the word and its colour. */
const SHOT_WORDS: Partial<Record<WeaponKind, [string, string]>> = {
  handgun: ['BANG!', '#ffd000'],
  revolver: ['BLAM!', '#ffd000'],
  shotgun: ['KA-BLAM!', '#ff8a00'],
  smg: ['RAT-A-TAT!', '#ffd000'],
  taser: ['ZZZAP!', '#80d0ff'],
  laser: ['PEW!', '#ff4060'],
  flamethrower: ['FWOOSH!', '#ff7a00'],
  blowgun: ['PFFT!', '#90d040'],
  rpg: ['WHOOSH!', '#ffd000'],
  fartGun: ['BRAAAP!', '#a0c040'],
  webShooter: ['THWIP!', '#ffffff'],
  chickenGun: ['BAWK!', '#ffffff'],
};

/** Proximity mines are drawn a bit bigger than life so they read on the floor. */
const MINE_SCALE = 1.5;
/** Woozy sway, radians. */
const WOOZY = { pitch: 0.06, yaw: 0.08, roll: 0.12 };
/** Status particles on other spies: one burst every `every` seconds. */
const STATUS_FX = { every: 0.06, flames: 3, bubbleChance: 0.35, gasChance: 0.3 };

interface ContainerAnim {
  view: FurnitureView;
  open: number;
  target: number;
  /** Contents drawn in it while it stands open, or null while it is shut. */
  shown: string | null;
}

interface DoorView {
  info: DoorInfo;
  pivot: THREE.Group;
  knob: THREE.Mesh;
}

export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, 1, 0.05, 80);
  private others = new Map<
    string,
    { rig: AvatarRig; avatar: AvatarId; last: number; fxAcc: number; web: THREE.Mesh | null }
  >();
  /** Your own status effects, for swaying and shaking the view. */
  private selfFx: EffectTimes = { burning: 0, stunned: 0, poisoned: 0, woozy: 0, webbed: 0 };
  private shakeAmount = 0;
  /** When each gun last showed its comic word, so rapid fire doesn't stack them. */
  private lastWord = new Map<string, number>();
  private roomGroups: THREE.Group[] = [];
  private doors: DoorView[] = [];
  private floorItemMeshes = new Map<number, THREE.Group>();
  private furniture = new Map<number, ContainerAnim>();
  private searching: number | null = null;
  private tvStatic = new StaticTexture();
  private lastRender = performance.now();
  private effects = new Effects();
  /** Rockets, webs, eggs, gas and chickens. */
  readonly movers: Movers;
  /** Seconds-ish progress of your own death fall, 0..1. */
  private selfDead = 0;
  private selfIsDead = false;
  private bagMeshes = new Map<number, THREE.Mesh>();
  private trapViews = new Map<number, THREE.Group>();
  private rotor: THREE.Mesh | null = null;
  private tracers: { line: THREE.Line; until: number }[] = [];
  private viewModel = new THREE.Group();
  private viewScene = new THREE.Scene();
  private viewCamera = new THREE.PerspectiveCamera(VIEW.fov, 1, 0.01, 5);
  private vm: ViewModel | null = null;
  private flash = muzzleFlash();
  private flashUntil = 0;
  private punchLeft = false;
  private lastEye: Vec3 = { x: 0, y: 0, z: 0 };
  private bobPhase = 0;
  private bobAmount = 0;
  private viewWeapon: WeaponKind | null = null;
  private recoil = 0;
  private building: Building | null = null;
  private mats = new Map<number, THREE.Material>();
  private fog = new THREE.Fog(COLORS.dark, 8, 26);
  /** Comic ink lines over the world, when the comic art style is on. */
  private ink: InkPass | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.movers = new Movers(this.effects);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    if (GAME_ART_STYLE === 'comic') this.ink = new InkPass(this.renderer);
    this.setupScene();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.renderer.autoClear = false;
    this.viewScene.add(this.viewModel);
  }

  private setupScene(): void {
    this.scene.background = new THREE.Color(COLORS.dark);
    this.scene.fog = this.fog;
    this.scene.add(new THREE.HemisphereLight(0xfff4d6, 0x404050, 1.8));
    const sun = new THREE.DirectionalLight(0xffffff, 1.0);
    sun.position.set(3, 8, 5);
    this.scene.add(sun);
    this.scene.add(this.camera);
    this.scene.add(this.effects.group);
    this.scene.add(this.movers.group);
  }

  /** Drops everything from the last match, for a rematch on a new building. */
  reset(): void {
    this.scene = new THREE.Scene();
    this.others.clear();
    this.roomGroups = [];
    this.doors = [];
    this.floorItemMeshes.clear();
    this.bagMeshes.clear();
    this.trapViews.clear();
    this.furniture.clear();
    this.searching = null;
    this.tracers = [];
    this.effects.clear();
    this.movers.clear();
    this.shakeAmount = 0;
    this.setupScene();
  }

  /** Shows the held weapon at the bottom right of the view. */
  setViewModel(kind: WeaponKind): void {
    if (kind === this.viewWeapon) return;
    this.viewWeapon = kind;
    this.viewModel.clear();
    this.vm = buildViewModel(kind);
    this.viewModel.add(this.vm.root);
    if (this.vm.muzzle) {
      this.flash.position.copy(this.vm.muzzle);
      this.vm.root.add(this.flash);
    }
    this.flash.visible = false;
  }

  /** Kicks the view model back (guns, with a muzzle flash) or swings it (melee). */
  recoilKick(): void {
    this.recoil = 1;
    if (this.vm?.muzzle) {
      this.flashUntil = performance.now() + VIEW.flashMs;
      this.flash.rotation.z = Math.random() * Math.PI;
    }
    this.punchLeft = !this.punchLeft;
  }

  private animateViewModel(now: number, dt: number, eye: Vec3): void {
    const vm = this.vm;
    if (!vm) return;
    this.recoil *= Math.pow(VIEW.recoilDecay, dt * 60);
    const moved = Math.hypot(eye.x - this.lastEye.x, eye.z - this.lastEye.z);
    this.lastEye = { ...eye };
    const speed = dt > 0 && moved < 1 ? moved / dt : 0;
    this.bobAmount +=
      (Math.min(1, speed / TUNING.player.walkSpeed) - this.bobAmount) * Math.min(1, dt * 8);
    this.bobPhase += moved * VIEW.bobStride;
    const bx = Math.sin(this.bobPhase) * VIEW.bob * this.bobAmount;
    const by = -Math.abs(Math.cos(this.bobPhase)) * VIEW.bob * this.bobAmount;
    const r = this.recoil;
    vm.root.position.set(bx, by, 0);
    vm.root.rotation.set(0, 0, 0);
    if (this.viewWeapon === 'fists') {
      for (const c of vm.root.children) {
        const punching = (c.name === 'left') === this.punchLeft;
        c.position.z = FIST_Z - (punching ? r * VIEW.punch : 0);
      }
    } else if (vm.melee) {
      vm.root.rotation.set(-r * 0.9, 0, r * 0.7);
      vm.root.position.x -= r * 0.15;
    } else {
      vm.root.position.z += r * VIEW.kick;
      vm.root.position.y += r * 0.02;
      vm.root.rotation.x = r * VIEW.kickTilt;
    }
    this.flash.visible = now < this.flashUntil;
    if (this.flash.visible) {
      const t = 1 - (this.flashUntil - now) / VIEW.flashMs;
      this.flash.scale.setScalar(0.8 + t * 0.7);
    }
  }

  addTracer(from: Vec3, to: Vec3, color = 0xfff2a0): void {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(from.x, from.y, from.z),
      new THREE.Vector3(to.x, to.y, to.z),
    ]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color }));
    this.scene.add(line);
    this.tracers.push({ line, until: performance.now() + 90 });
  }

  /** Visible gunfire: a muzzle blast (for other players' guns), then whatever the gun throws. */
  shotFx(from: Vec3, to: Vec3, mine: boolean, weapon: WeaponKind): void {
    const a = new THREE.Vector3(from.x, from.y, from.z);
    const b = new THREE.Vector3(to.x, to.y, to.z);
    const word = SHOT_WORDS[weapon];
    const now = performance.now();
    const key = `${weapon}:${mine}`;
    if (word && now - (this.lastWord.get(key) ?? 0) > WORD_GAP_MS) {
      this.lastWord.set(key, now);
      // Over the shooter's gun when it's someone else; out where it lands when it's yours.
      const at = mine ? a.clone().lerp(b, 0.6) : a.clone();
      this.effects.word(word[0], at.add(new THREE.Vector3(0, 0.45, 0)), word[1], mine ? 0.7 : 1);
    }
    switch (weapon) {
      case 'flamethrower':
        return this.effects.flameJet(a, b);
      case 'laser':
      case 'taser':
        return this.effects.bolt(a, b, weapon);
      case 'blowgun':
        return this.effects.dart(a, b);
      case 'fartGun':
        return this.effects.gasJet(a, b);
      case 'webShooter':
      case 'chickenGun':
        return;
      case 'rpg':
        if (!mine) this.effects.muzzleBlast(a, b);
        return;
      case 'fists':
      case 'pipe':
        return;
      default:
        this.addTracer(from, to);
        if (!mine) this.effects.muzzleBlast(a, b);
        this.effects.impact(b);
    }
  }

  /** A blast you can see; the view shakes more the closer you are. */
  explosion(pos: Vec3, radius: number): void {
    const b = this.building;
    const floor = b ? b.rooms[roomAt(pos)]!.bounds.min.y : pos.y - 0.5;
    this.effects.explosion(new THREE.Vector3(pos.x, pos.y, pos.z), radius, floor);
    const d = Math.hypot(
      pos.x - this.lastEye.x,
      pos.y - this.lastEye.y - TUNING.player.eyeHeight,
      pos.z - this.lastEye.z,
    );
    this.shakeAmount = Math.max(
      this.shakeAmount,
      SHAKE.boom * Math.max(0, 1 - d / SHAKE.boomRange),
    );
  }

  /** Your own status effects: woozy sways the view, stunned shakes it. */
  setSelfEffects(fx: EffectTimes): void {
    this.selfFx = fx;
  }

  /** You died: the view drops to the floor and tips over. */
  setSelfDead(dead: boolean): void {
    this.selfIsDead = dead;
    if (!dead) this.selfDead = 0;
  }

  /**
   * Traps you know about: yours (blue), and others' you spotted or scanned
   * (red). Level 1 traps carry a blinking light.
   */
  setTraps(traps: TrapState[]): void {
    const b = this.building;
    if (!b) return;
    const seen = new Set<number>();
    for (const t of traps) {
      seen.add(t.id);
      if (this.trapViews.has(t.id)) continue;
      const g = new THREE.Group();
      const color = t.mine ? 0x40c0ff : 0xff3030;
      const f = t.furniture === null ? undefined : b.furniture[t.furniture];
      if (f) {
        const c = { x: (f.box.min.x + f.box.max.x) / 2, z: (f.box.min.z + f.box.max.z) / 2 };
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.4, 16), this.mat(color, true));
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(c.x, f.box.max.y + 0.02, c.z);
        g.add(ring);
        // The trap itself sits on the rug or the container (it blinks at level 1).
        const m = trapModel(t.kind, t.level);
        m.position.set(c.x, f.box.max.y + 0.06, c.z);
        g.add(m);
      }
      const door = t.door === null ? undefined : b.doors[t.door];
      if (door) {
        // An anvil on a little shelf above the door, on both sides of the wall, so it shows
        // from either room.
        const c = {
          x: (door.box.min.x + door.box.max.x) / 2,
          z: (door.box.min.z + door.box.max.z) / 2,
        };
        const n = door.along === 'x' ? { x: 0, z: 1 } : { x: 1, z: 0 };
        const half =
          door.along === 'x'
            ? (door.box.max.z - door.box.min.z) / 2
            : (door.box.max.x - door.box.min.x) / 2;
        for (const side of [-1, 1]) {
          const out = half + ANVIL.shelfDepth / 2;
          const x = c.x + n.x * side * out;
          const z = c.z + n.z * side * out;
          const y = door.box.max.y + ANVIL.lift;
          const shelf = new THREE.Mesh(
            new THREE.BoxGeometry(
              door.along === 'x' ? ANVIL.shelfWidth : ANVIL.shelfDepth,
              0.04,
              door.along === 'x' ? ANVIL.shelfDepth : ANVIL.shelfWidth,
            ),
            this.mat(0x6a4a2a),
          );
          shelf.position.set(x, y - 0.02, z);
          g.add(shelf);
          const anvil = trapModel('anvilTrap', t.level);
          anvil.scale.multiplyScalar(ANVIL.scale);
          anvil.position.set(x, y, z);
          if (door.along === 'z') anvil.rotation.y = Math.PI / 2;
          g.add(anvil);
        }
      }
      if (t.pos) {
        // A proximity mine stuck on a wall (face out along the normal), or lying on the floor.
        const mine = trapModel('proxMine', t.level);
        mine.scale.setScalar(MINE_SCALE);
        mine.position.set(t.pos.x, t.pos.y, t.pos.z);
        if (t.normal) {
          const n = new THREE.Vector3(t.normal.x, 0, t.normal.z);
          mine.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
        }
        g.add(mine);
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.38, 16), this.mat(color, true));
        if (t.normal) ring.lookAt(t.normal.x, 0, t.normal.z);
        else ring.rotation.x = -Math.PI / 2;
        ring.position.set(
          t.pos.x + (t.normal?.x ?? 0) * 0.02,
          t.pos.y + (t.normal ? 0 : 0.015),
          t.pos.z + (t.normal?.z ?? 0) * 0.02,
        );
        g.add(ring);
      }
      this.scene.add(g);
      this.trapViews.set(t.id, g);
    }
    for (const [id, g] of this.trapViews) {
      if (!seen.has(id)) {
        this.scene.remove(g);
        this.trapViews.delete(id);
      }
    }
  }

  /** Dropped bags of dead players. */
  setBags(bags: { id: number; pos: Vec3 }[]): void {
    const seen = new Set<number>();
    for (const b of bags) {
      seen.add(b.id);
      if (this.bagMeshes.has(b.id)) continue;
      const m = boxMesh(
        { min: { x: -0.35, y: 0, z: -0.2 }, max: { x: 0.35, y: 0.3, z: 0.2 } },
        this.mat(0x2f4f2f),
      );
      m.position.set(b.pos.x, b.pos.y, b.pos.z);
      this.scene.add(m);
      this.bagMeshes.set(b.id, m);
      this.effects.bloodPool(`bag${b.id}`, new THREE.Vector3(b.pos.x, b.pos.y, b.pos.z));
    }
    for (const [id, m] of this.bagMeshes) {
      if (!seen.has(id)) {
        this.scene.remove(m);
        this.bagMeshes.delete(id);
      }
    }
  }

  private mat(color: number, unlit = false): THREE.Material {
    const key = unlit ? -color - 1 : color;
    let m = this.mats.get(key);
    if (!m) {
      m = unlit ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color });
      this.mats.set(key, m);
    }
    return m;
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const lines = Math.min(INTERNAL_LINES, h);
    this.renderer.setSize(Math.round((lines * w) / h), lines, false);
    this.ink?.setSize(Math.round((lines * w) / h), lines);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.viewCamera.aspect = w / h;
    this.viewCamera.updateProjectionMatrix();
  }

  /** Landing pad and a blocky helicopter waiting on the roof. */
  private buildHelicopter(b: Building): void {
    const g = this.roomGroups[ROOF_INDEX]!;
    const h = b.helipad;
    const y = h.min.y + 0.05;
    g.add(
      boxMesh(
        { min: { x: h.min.x, y, z: h.min.z }, max: { x: h.max.x, y: y + 0.02, z: h.max.z } },
        this.mat(COLORS.helipad, true),
      ),
    );
    const cx = (h.min.x + h.max.x) / 2;
    const cz = (h.min.z + h.max.z) / 2;
    // "H" marking.
    const m = this.mat(0xffffff, true);
    for (const dx of [-0.5, 0.5])
      g.add(
        boxMesh(
          {
            min: { x: cx + dx - 0.1, y: y + 0.02, z: cz - 0.7 },
            max: { x: cx + dx + 0.1, y: y + 0.04, z: cz + 0.7 },
          },
          m,
        ),
      );
    g.add(
      boxMesh(
        {
          min: { x: cx - 0.5, y: y + 0.02, z: cz - 0.1 },
          max: { x: cx + 0.5, y: y + 0.04, z: cz + 0.1 },
        },
        m,
      ),
    );
    // Hovering just above the pad so you can walk under it to board.
    const body = this.mat(COLORS.helicopter);
    const hy = y + 2.2;
    g.add(
      boxMesh(
        {
          min: { x: cx - 1.1, y: hy, z: cz - 0.8 },
          max: { x: cx + 1.1, y: hy + 1.2, z: cz + 0.8 },
        },
        body,
      ),
    );
    g.add(
      boxMesh(
        {
          min: { x: cx + 1.1, y: hy + 0.5, z: cz - 0.15 },
          max: { x: cx + 3.2, y: hy + 0.8, z: cz + 0.15 },
        },
        body,
      ),
    );
    g.add(
      boxMesh(
        {
          min: { x: cx - 0.06, y: hy + 1.2, z: cz - 0.06 },
          max: { x: cx + 0.06, y: hy + 1.45, z: cz + 0.06 },
        },
        body,
      ),
    );
    this.rotor = boxMesh(
      { min: { x: -2.6, y: 0, z: -0.12 }, max: { x: 2.6, y: 0.05, z: 0.12 } },
      this.mat(0x222222),
    );
    this.rotor.position.set(cx, hy + 1.45, cz);
    g.add(this.rotor);
    // Rope ladder down to the pad.
    g.add(
      boxMesh(
        { min: { x: cx - 0.03, y, z: cz - 0.03 }, max: { x: cx + 0.03, y: hy, z: cz + 0.03 } },
        this.mat(0xc9a227),
      ),
    );
  }

  buildBuilding(b: Building): void {
    this.building = b;
    this.roomGroups = buildRoomShells(b);
    for (const g of this.roomGroups) {
      g.visible = false;
      this.scene.add(g);
    }
    for (const f of b.furniture) {
      const view = buildFurniture(f, roomLight(b.rooms[f.room]!), this.tvStatic);
      this.roomGroups[f.room]!.add(view.root);
      this.furniture.set(f.id, { view, open: 0, target: 0, shown: null });
    }
    this.buildHelicopter(b);
    const ladderSets = new Map<number, MeshSet>();
    for (const l of b.ladders) {
      const v = l.volume;
      let set = ladderSets.get(l.from);
      if (!set) ladderSets.set(l.from, (set = new MeshSet()));
      const metal = set.get('metal');
      const light = flatLight();
      const x = l.wallSide === 'x+' ? v.max.x - 0.06 : v.min.x + 0.06;
      const cz = (v.min.z + v.max.z) / 2;
      const top = v.max.y - TUNING.building.ladderTopClearance + 1;
      for (const dz of [-0.3, 0.3]) {
        metal.addBox(
          {
            min: { x: x - 0.03, y: v.min.y, z: cz + dz - 0.03 },
            max: { x: x + 0.03, y: top, z: cz + dz + 0.03 },
          },
          light,
          { tile: 0.5, segment: 8 },
        );
      }
      for (let y = v.min.y + 0.3; y < top; y += 0.35) {
        metal.addBox(
          {
            min: { x: x - 0.03, y, z: cz - 0.3 },
            max: { x: x + 0.03, y: y + 0.04, z: cz + 0.3 },
          },
          light,
          { tile: 0.5, segment: 8 },
        );
      }
    }
    for (const [room, set] of ladderSets) set.addTo(this.roomGroups[room]!);
    for (const d of b.doors) {
      const box = d.box;
      const pivot = new THREE.Group();
      // Hinge at the low end of the doorway, in the middle of the wall.
      const hx = d.along === 'x' ? box.min.x : (box.min.x + box.max.x) / 2;
      const hz = d.along === 'z' ? box.min.z : (box.min.z + box.max.z) / 2;
      pivot.position.set(hx, box.min.y, hz);
      const panelBox: Aabb = {
        min: { x: box.min.x - hx, y: 0, z: box.min.z - hz },
        max: { x: box.max.x - hx, y: box.max.y - box.min.y, z: box.max.z - hz },
      };
      // Doors are a bit thinner than the wall so the frame reads.
      if (d.along === 'x') {
        panelBox.min.z += 0.04;
        panelBox.max.z -= 0.04;
      } else {
        panelBox.min.x += 0.04;
        panelBox.max.x -= 0.04;
      }
      const panel = new LitMeshBuilder();
      panel.addBox(panelBox, flatLight(), { uv: 'fit', segment: 4 });
      pivot.add(panel.build(texturedMaterial('door')));
      // Knob.
      const kx = d.along === 'x' ? panelBox.max.x - 0.15 : 0;
      const kz = d.along === 'z' ? panelBox.max.z - 0.15 : 0;
      const knob = boxMesh(
        {
          min: { x: kx - 0.12, y: 1.0, z: kz - 0.12 },
          max: { x: kx + 0.12, y: 1.08, z: kz + 0.12 },
        },
        this.mat(0xc9a227),
      );
      pivot.add(knob);
      this.scene.add(pivot);
      this.doors.push({ info: d, pivot, knob });
    }
  }

  /** The container you are picking (opens while you work on it), or null. */
  setSearching(id: number | null): void {
    if (id === this.searching) return;
    const old = this.searching === null ? undefined : this.furniture.get(this.searching);
    if (old && old.shown === null) old.target = 0;
    this.searching = id;
    const c = id === null ? undefined : this.furniture.get(id);
    if (c) c.target = 1;
  }

  /**
   * Opened containers stay open and show what is left in them, each item at the
   * spot the server uses for aiming at it. The server only lists containers in
   * rooms you can see; opened ones never shut, so the rest are left as they are.
   */
  setOpenContainers(list: readonly OpenContainerState[]): void {
    for (const c of list) {
      const a = this.furniture.get(c.furnitureId);
      if (!a) continue;
      a.target = 1;
      const key = c.items.map((i) => `${i.id}:${i.kind}`).join();
      if (a.shown === key) continue;
      a.shown = key;
      const f = a.view.info;
      fillTray(
        a.view,
        c.items.map((i) => i.kind),
        c.items.map((_, i) => containerItemSpot(f, i, c.items.length)),
        a.open,
      );
    }
  }

  private animateFurniture(now: number, dt: number): void {
    for (const c of this.furniture.values()) {
      if (c.open === c.target) continue;
      const step = FURNITURE_ANIM.speed * dt;
      c.open =
        c.open < c.target ? Math.min(c.target, c.open + step) : Math.max(c.target, c.open - step);
      c.view.pose(c.open);
    }
  }

  setDoor(id: number, state: { open: boolean; locked: boolean; broken: boolean }): void {
    const d = this.doors[id];
    if (!d) return;
    if (state.broken) {
      // Smashed to splinters: just an empty doorway now.
      for (const c of d.pivot.children) c.visible = false;
      return;
    }
    d.pivot.rotation.set(0, state.open ? -Math.PI / 2 : 0, 0);
    d.knob.material = this.mat(state.locked ? 0xb03020 : 0xc9a227);
  }

  /** Items lying on the floor where you can see them. */
  setFloorItems(items: { id: number; kind: ItemKind; pos: Vec3 }[]): void {
    const seen = new Set<number>();
    for (const it of items) {
      seen.add(it.id);
      let m = this.floorItemMeshes.get(it.id);
      if (!m) {
        m = itemModel(it.kind);
        // Big enough to spot from across the room.
        m.scale.setScalar(1.6);
        this.scene.add(m);
        this.floorItemMeshes.set(it.id, m);
      }
      m.position.set(
        it.pos.x,
        it.pos.y + 0.05 + Math.sin(performance.now() / 300 + it.id) * 0.03,
        it.pos.z,
      );
      m.rotation.y += 0.02;
    }
    for (const [id, m] of this.floorItemMeshes) {
      if (!seen.has(id)) {
        this.scene.remove(m);
        this.floorItemMeshes.delete(id);
      }
    }
  }

  /** Shows only the given rooms, plus doors touching them. */
  setVisibleRooms(rooms: Set<number>): void {
    this.roomGroups.forEach((g, i) => (g.visible = rooms.has(i)));
    for (const d of this.doors) d.pivot.visible = rooms.has(d.info.a) || rooms.has(d.info.b);
    const outside = rooms.has(ROOF_INDEX);
    const bg = outside ? COLORS.sky : COLORS.dark;
    (this.scene.background as THREE.Color).setHex(bg);
    this.fog.color.setHex(bg);
  }

  /** Places visible opponents and animates them. */
  setOthers(list: EntityState[]): void {
    const seen = new Set<string>();
    const now = performance.now();
    for (const e of list) {
      seen.add(e.id);
      let o = this.others.get(e.id);
      if (!o || o.avatar !== e.avatar) {
        if (o) this.scene.remove(o.rig.root);
        o = { rig: new AvatarRig(e.avatar), avatar: e.avatar, last: now, fxAcc: 0, web: null };
        this.scene.add(o.rig.root);
        this.others.set(e.id, o);
      }
      const dt = Math.min(0.1, (now - o.last) / 1000);
      o.last = now;
      const p = new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z);
      o.rig.update(dt, p, e.yaw, e.dead, e.weapon);
      this.statusFx(o, p, e.effects, dt);
      if (e.dead) {
        // Under the chest of a spy who fell backwards.
        const back = new THREE.Vector3(Math.sin(e.yaw), 0, Math.cos(e.yaw)).multiplyScalar(0.9);
        this.effects.bloodPool(`dead${e.id}:${Math.round(p.x)},${Math.round(p.z)}`, p.add(back));
      }
    }
    for (const [id, o] of this.others) {
      if (!seen.has(id)) {
        this.scene.remove(o.rig.root);
        if (o.web) this.scene.remove(o.web);
        this.others.delete(id);
      }
    }
  }

  /** Flames, sparks, bubbles, gas and webs on a spy with status effects. */
  private statusFx(
    o: { fxAcc: number; web: THREE.Mesh | null },
    pos: THREE.Vector3,
    fx: EffectTimes,
    dt: number,
  ): void {
    o.fxAcc += dt;
    if (o.fxAcc >= STATUS_FX.every) {
      o.fxAcc = 0;
      const body = () =>
        new THREE.Vector3(
          pos.x + (Math.random() - 0.5) * 0.4,
          pos.y + 0.2 + Math.random() * 1.4,
          pos.z + (Math.random() - 0.5) * 0.4,
        );
      const head = new THREE.Vector3(pos.x, pos.y + 1.85, pos.z);
      if (fx.burning > 0) for (let i = 0; i < STATUS_FX.flames; i++) this.effects.lick(body());
      if (fx.stunned > 0) this.effects.puff(head.clone(), 'zap');
      if (fx.poisoned > 0 && Math.random() < STATUS_FX.bubbleChance)
        this.effects.puff(body(), 'poison');
      if (fx.woozy > 0 && Math.random() < STATUS_FX.gasChance)
        this.effects.puff(head.clone(), 'gas');
    }
    if (fx.webbed > 0 && !o.web) {
      o.web = new THREE.Mesh(
        new THREE.PlaneGeometry(1.1, 1.9),
        new THREE.MeshBasicMaterial({
          map: webTexture(),
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      this.scene.add(o.web);
    } else if (fx.webbed <= 0 && o.web) {
      this.scene.remove(o.web);
      o.web = null;
    }
    if (o.web) {
      o.web.position.set(pos.x, pos.y + 0.95, pos.z);
      o.web.quaternion.copy(this.camera.quaternion);
    }
  }

  render(eye: Vec3, yaw: number, pitch = 0): void {
    for (const g of this.trapViews.values()) blinkTraps(g, performance.now());
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastRender) / 1000);
    this.lastRender = now;
    this.animateFurniture(now, dt);
    this.movers.tick(now, this.camera);
    this.tvStatic.update(now);
    if (this.rotor) this.rotor.rotation.y = now / 60;
    this.tracers = this.tracers.filter((t) => {
      if (t.until > now) return true;
      this.scene.remove(t.line);
      t.line.geometry.dispose();
      return false;
    });
    this.animateViewModel(now, dt, eye);
    if (this.selfIsDead) this.selfDead = Math.min(1, this.selfDead + dt / DEATH_CAM.fall);
    const fall = this.selfDead * this.selfDead;
    const eyeY = TUNING.player.eyeHeight * (1 - fall) + DEATH_CAM.floorEye * fall;
    // Woozy: a slow drunken sway. Stunned and explosions: a shake.
    const sec = now / 1000;
    const woozy = this.selfFx.woozy > 0 && !this.selfIsDead ? 1 : 0;
    const shake =
      this.shakeAmount + (this.selfFx.stunned > 0 && !this.selfIsDead ? SHAKE.stunned : 0);
    this.shakeAmount *= Math.pow(SHAKE.decay, dt * 60);
    const jitter = () => (Math.random() - 0.5) * shake;
    this.camera.position.set(eye.x + jitter(), eye.y + eyeY + jitter(), eye.z + jitter());
    this.camera.rotation.set(
      pitch * (1 - fall) + DEATH_CAM.pitch * fall + woozy * WOOZY.pitch * Math.sin(sec * 1.3),
      yaw + woozy * WOOZY.yaw * Math.sin(sec * 0.9),
      DEATH_CAM.roll * fall + woozy * WOOZY.roll * Math.sin(sec * 0.7) + jitter() * 0.3,
      'YXZ',
    );
    this.viewModel.visible = !this.selfIsDead;
    this.effects.update(now, this.camera);
    if (this.ink) {
      this.ink.render(this.renderer, this.scene, this.camera, [this.viewScene, this.viewCamera]);
      return;
    }
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    // Held weapon on top, so it never clips into walls.
    this.renderer.clearDepth();
    this.renderer.render(this.viewScene, this.viewCamera);
  }

  get loaded(): boolean {
    return this.building !== null;
  }
}
