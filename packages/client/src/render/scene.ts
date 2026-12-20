import * as THREE from 'three';
import {
  AVATARS,
  TUNING,
  type Aabb,
  type EntityState,
  type RoomGeometry,
  type Vec3,
} from '@spycraft/shared';

/** Vertical resolution the scene renders at before being scaled up, for the retro look. */
const INTERNAL_LINES = 480;

export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, 1, 0.05, 60);
  private others = new Map<string, THREE.Group>();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    this.scene.background = new THREE.Color(0x0b0b10);
    this.scene.fog = new THREE.Fog(0x0b0b10, 6, 22);
    this.scene.add(new THREE.HemisphereLight(0xfff4d6, 0x303040, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(3, 8, 5);
    this.scene.add(sun);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const lines = Math.min(INTERNAL_LINES, h);
    this.renderer.setSize(Math.round((lines * w) / h), lines, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  buildRoom(room: RoomGeometry): void {
    const s = room.size;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(s, s, 8, 8),
      new THREE.MeshLambertMaterial({ color: 0x5a3e2b }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(s / 2, 0, s / 2);
    this.scene.add(floor);
    const grid = new THREE.GridHelper(s, 8, 0x3a281c, 0x3a281c);
    grid.position.set(s / 2, 0.005, s / 2);
    this.scene.add(grid);
    // Unlit so it is not lost in shadow; the lights all point down.
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(s, s),
      new THREE.MeshBasicMaterial({ color: 0x6e6a5e }),
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(s / 2, room.height, s / 2);
    this.scene.add(ceiling);
    room.walls.forEach((w, i) => this.addBox(w, i % 2 ? 0x8a9a7b : 0x7b8a9a));
    for (const f of room.furniture) this.addBox(f, 0x9c6b30);
  }

  private addBox(b: Aabb, color: number): void {
    const size = new THREE.Vector3(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(size.x, size.y, size.z),
      new THREE.MeshLambertMaterial({ color }),
    );
    mesh.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
    this.scene.add(mesh);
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
    }
    for (const [id, g] of this.others) {
      if (!seen.has(id)) {
        this.scene.remove(g);
        this.others.delete(id);
      }
    }
  }

  render(eye: Vec3, yaw: number): void {
    this.camera.position.set(eye.x, eye.y + TUNING.player.eyeHeight, eye.z);
    this.camera.rotation.set(0, yaw, 0, 'YXZ');
    this.renderer.render(this.scene, this.camera);
  }
}
