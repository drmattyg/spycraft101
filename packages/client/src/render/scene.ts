import * as THREE from 'three';
import {
  AVATARS,
  FURNITURE,
  ITEMS,
  ROOF_INDEX,
  WEAPONS,
  TUNING,
  type Aabb,
  type Building,
  type DoorInfo,
  type EntityState,
  type ItemKind,
  type TrapState,
  type Vec3,
  type WeaponKind,
} from '@spycraft/shared';

/** Vertical resolution the scene renders at before being scaled up, for the retro look. */
const INTERNAL_LINES = 480;
const WALL_COLORS = [0x7b8a9a, 0x8a9a7b, 0x9a8a7b];
const COLORS = {
  floor: 0x5a3e2b,
  ceiling: 0x6e6a5e,
  roof: 0x4a4a50,
  parapet: 0x6a6a70,
  door: 0x6b4423,
  ladder: 0xb0b0b8,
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

interface DoorView {
  info: DoorInfo;
  pivot: THREE.Group;
  knob: THREE.Mesh;
}

export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, 1, 0.05, 80);
  private others = new Map<string, THREE.Group>();
  private roomGroups: THREE.Group[] = [];
  private doors: DoorView[] = [];
  private floorItemMeshes = new Map<number, THREE.Mesh>();
  private bagMeshes = new Map<number, THREE.Mesh>();
  private trapViews = new Map<number, THREE.Group>();
  private rotor: THREE.Mesh | null = null;
  private tracers: { line: THREE.Line; until: number }[] = [];
  private viewModel = new THREE.Group();
  private viewWeapon: WeaponKind | null = null;
  private recoil = 0;
  private building: Building | null = null;
  private mats = new Map<number, THREE.Material>();
  private fog = new THREE.Fog(COLORS.dark, 8, 26);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    this.setupScene();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.camera.add(this.viewModel);
  }

  private setupScene(): void {
    this.scene.background = new THREE.Color(COLORS.dark);
    this.scene.fog = this.fog;
    this.scene.add(new THREE.HemisphereLight(0xfff4d6, 0x404050, 1.8));
    const sun = new THREE.DirectionalLight(0xffffff, 1.0);
    sun.position.set(3, 8, 5);
    this.scene.add(sun);
    this.scene.add(this.camera);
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
    this.tracers = [];
    this.setupScene();
  }

  /** Shows the held weapon at the bottom right of the view. */
  setViewModel(kind: WeaponKind): void {
    if (kind === this.viewWeapon) return;
    this.viewWeapon = kind;
    this.viewModel.clear();
    const m = this.mat(WEAPONS[kind].color);
    const add = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      this.viewModel.add(mesh);
    };
    if (kind === 'fists') {
      add(0.05, 0.05, 0.07, 0.17, -0.2, -0.5);
      add(0.05, 0.05, 0.07, -0.17, -0.2, -0.5);
    } else if (kind === 'pipe') {
      add(0.035, 0.035, 0.6, 0.22, -0.2, -0.55);
    } else {
      const long = kind === 'shotgun' ? 0.55 : kind === 'revolver' ? 0.28 : 0.22;
      add(0.05, 0.07, long, 0.2, -0.17, -0.35 - long / 2);
      add(0.04, 0.1, 0.05, 0.2, -0.24, -0.37);
    }
  }

  /** Kicks the view model back after an attack. */
  recoilKick(): void {
    this.recoil = 1;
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

  /** Traps you know about: yours, or ones your scanner revealed (theirs in red). */
  setTraps(traps: TrapState[]): void {
    const b = this.building;
    if (!b) return;
    const seen = new Set<number>();
    for (const t of traps) {
      seen.add(t.id);
      if (this.trapViews.has(t.id)) continue;
      const g = new THREE.Group();
      const color = t.mine ? 0x40c0ff : 0xff3030;
      const rug = t.furniture === null ? undefined : b.furniture[t.furniture];
      if (rug) {
        const c = {
          x: (rug.box.min.x + rug.box.max.x) / 2,
          z: (rug.box.min.z + rug.box.max.z) / 2,
        };
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.4, 16), this.mat(color, true));
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(c.x, rug.box.max.y + 0.02, c.z);
        g.add(ring);
      }
      const mount = t.mount === null ? undefined : b.furniture[t.mount];
      const door = t.door === null ? undefined : b.doors[t.door];
      if (mount && door) {
        const y = b.rooms[mount.room]!.bounds.min.y + TUNING.traps.gunHeight;
        const from = new THREE.Vector3(
          (mount.box.min.x + mount.box.max.x) / 2,
          y,
          (mount.box.min.z + mount.box.max.z) / 2,
        );
        const to = new THREE.Vector3(
          (door.box.min.x + door.box.max.x) / 2,
          y,
          (door.box.min.z + door.box.max.z) / 2,
        );
        const gun = boxMesh(
          { min: { x: -0.12, y: -0.08, z: -0.12 }, max: { x: 0.12, y: 0.08, z: 0.12 } },
          this.mat(color, true),
        );
        gun.position.copy(from);
        g.add(gun);
        const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
        g.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color })));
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
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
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
    this.roomGroups = Array.from({ length: b.rooms.length + 1 }, () => {
      const g = new THREE.Group();
      g.visible = false;
      this.scene.add(g);
      return g;
    });
    for (const s of b.solids) {
      const floorNo = s.room === ROOF_INDEX ? 0 : b.rooms[s.room]!.floor;
      const color =
        s.kind === 'wall'
          ? WALL_COLORS[floorNo]!
          : s.kind === 'floor'
            ? s.room === ROOF_INDEX
              ? COLORS.roof
              : COLORS.floor
            : s.kind === 'ceiling'
              ? COLORS.ceiling
              : COLORS.parapet;
      this.roomGroups[s.room]!.add(boxMesh(s.box, this.mat(color, s.kind === 'ceiling')));
    }
    for (const f of b.furniture) {
      const def = FURNITURE[f.kind];
      const g = this.roomGroups[f.room]!;
      g.add(boxMesh(f.box, this.mat(def.color)));
      if (f.kind === 'tv') {
        // Screen: a lighter panel on the top half of the front.
        const fx = -Math.sin(f.facing) * 0.01;
        const fz = -Math.cos(f.facing) * 0.01;
        const b2 = f.box;
        const inset = 0.08;
        const along = Math.abs(Math.sin(f.facing)) < 0.5 ? 'x' : 'z';
        const front = {
          x: fx > 0 ? b2.max.x : fx < 0 ? b2.min.x : 0,
          z: fz > 0 ? b2.max.z : fz < 0 ? b2.min.z : 0,
        };
        const screen: Aabb =
          along === 'x'
            ? {
                min: { x: b2.min.x + inset, y: b2.min.y + 0.55, z: front.z - 0.01 },
                max: { x: b2.max.x - inset, y: b2.max.y - inset, z: front.z + 0.01 },
              }
            : {
                min: { x: front.x - 0.01, y: b2.min.y + 0.55, z: b2.min.z + inset },
                max: { x: front.x + 0.01, y: b2.max.y - inset, z: b2.max.z - inset },
              };
        g.add(boxMesh(screen, this.mat(0x7fa7a0, true)));
      }
    }
    this.buildHelicopter(b);
    for (const l of b.ladders) {
      const v = l.volume;
      const g = this.roomGroups[l.from]!;
      const x = l.wallSide === 'x+' ? v.max.x - 0.06 : v.min.x + 0.06;
      const cz = (v.min.z + v.max.z) / 2;
      const top = v.max.y - TUNING.building.ladderTopClearance + 1;
      const m = this.mat(COLORS.ladder);
      for (const dz of [-0.3, 0.3]) {
        g.add(
          boxMesh(
            {
              min: { x: x - 0.03, y: v.min.y, z: cz + dz - 0.03 },
              max: { x: x + 0.03, y: top, z: cz + dz + 0.03 },
            },
            m,
          ),
        );
      }
      for (let y = v.min.y + 0.3; y < top; y += 0.35) {
        g.add(
          boxMesh(
            {
              min: { x: x - 0.03, y, z: cz - 0.3 },
              max: { x: x + 0.03, y: y + 0.04, z: cz + 0.3 },
            },
            m,
          ),
        );
      }
    }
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
      pivot.add(boxMesh(panelBox, this.mat(COLORS.door)));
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
        m = boxMesh(
          { min: { x: -0.15, y: 0, z: -0.08 }, max: { x: 0.15, y: 0.06, z: 0.08 } },
          this.mat(ITEMS[it.kind].color, true),
        );
        this.scene.add(m);
        this.floorItemMeshes.set(it.id, m);
      }
      m.position.set(
        it.pos.x,
        it.pos.y + 0.03 + Math.sin(performance.now() / 300 + it.id) * 0.03,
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

  private makeAvatar(e: EntityState): THREE.Group {
    const a = AVATARS[e.avatar];
    const g = new THREE.Group();
    const h = TUNING.player.height;
    const r = TUNING.player.radius;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(r * 2, h, r * 2),
      new THREE.MeshLambertMaterial({ color: a.color }),
    );
    body.position.y = h / 2;
    // Visor on the front so you can tell which way they face.
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(r * 1.6, 0.18, 0.08),
      new THREE.MeshBasicMaterial({ color: a.accent }),
    );
    visor.position.set(0, TUNING.player.eyeHeight, -r - 0.02);
    g.add(body, visor);
    this.scene.add(g);
    return g;
  }

  /** Places visible opponents, easing toward their latest snapshot position by factor k. */
  setOthers(list: EntityState[], k: number): void {
    const seen = new Set<string>();
    for (const e of list) {
      seen.add(e.id);
      let g = this.others.get(e.id);
      if (!g) {
        g = this.makeAvatar(e);
        g.position.set(e.pos.x, e.pos.y, e.pos.z);
        this.others.set(e.id, g);
      }
      g.position.lerp(new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z), k);
      g.rotation.y = e.yaw;
      // Dead: lying on the floor.
      g.rotation.x = e.dead ? -Math.PI / 2 : 0;
      if (e.dead) g.position.y = e.pos.y + TUNING.player.radius;
    }
    for (const [id, g] of this.others) {
      if (!seen.has(id)) {
        this.scene.remove(g);
        this.others.delete(id);
      }
    }
  }

  render(eye: Vec3, yaw: number, pitch = 0): void {
    const now = performance.now();
    if (this.rotor) this.rotor.rotation.y = now / 60;
    this.tracers = this.tracers.filter((t) => {
      if (t.until > now) return true;
      this.scene.remove(t.line);
      t.line.geometry.dispose();
      return false;
    });
    this.recoil *= 0.82;
    this.viewModel.position.set(0, this.recoil * 0.03, this.recoil * 0.08);
    this.viewModel.rotation.x = this.recoil * 0.25;
    this.camera.position.set(eye.x, eye.y + TUNING.player.eyeHeight, eye.z);
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    this.renderer.render(this.scene, this.camera);
  }

  get loaded(): boolean {
    return this.building !== null;
  }
}
