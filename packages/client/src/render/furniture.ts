import * as THREE from 'three';
import { FURNITURE, type FurnitureInfo, type ItemKind, type Vec3 } from '@spycraft/shared';
import type { LightFn } from './lit-mesh.ts';
import { footprint, itemModel, ModelBuilder, placedLight } from './models.ts';
import type { StaticTexture } from './textures.ts';
import { extinguisherModel } from './props.ts';

/** Animation tuning for containers. */
export const FURNITURE_ANIM = {
  /** How far the top drawer slides out, metres. */
  drawerTravel: 0.4,
  /** Cabinet doors and the painting swing this far open, radians. */
  swing: 1.9,
  /** Open/close speed, fraction of fully open per second. */
  speed: 3.5,
};

const DARK = 0x150f0a;
/** Depth of the visible tray in each drawer. */
const DRAWER_DEPTH = 0.12;
const PLASTIC = 0x34343a;

/**
 * A piece of furniture: the static body plus moving parts. Local frame: x across the front,
 * y up from the floor (or the bottom edge for wall pieces), front facing -z, back against +z.
 */
export interface FurnitureView {
  info: FurnitureInfo;
  root: THREE.Group;
  /** Poses moving parts: 0 closed, 1 fully open. */
  pose(t: number): void;
  /** Found items are shown here; it moves with the drawer. Null for pieces that hold nothing. */
  tray: THREE.Group | null;
  trayW: number;
  trayD: number;
}

function hinge(x: number, y: number, z: number, child: THREE.Object3D): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  child.position.set(-x, -y, -z);
  g.add(child);
  return g;
}

function drawers(W: number, H: number, D: number, light: LightFn): Omit<FurnitureView, 'info'> {
  const root = new THREE.Group();
  const body = new ModelBuilder(light);
  body.c('wood', 0, 0.04, -0.01, W - 0.04, 0.08, D - 0.04);
  body.c('wood', -(W / 2 - 0.02), H / 2, 0, 0.04, H, D);
  body.c('wood', W / 2 - 0.02, H / 2, 0, 0.04, H, D);
  body.c('wood', 0, H - 0.02, -0.01, W + 0.04, 0.04, D + 0.03);
  body.c('wood', 0, H / 2, D / 2 - 0.01, W - 0.08, H - 0.1, 0.02);
  body.c(DARK, 0, H / 2, D / 2 - 0.025, W - 0.08, H - 0.12, 0.01);
  const rows = 3;
  const rowH = (H - 0.12) / rows;
  for (let i = 1; i < rows; i++) body.c('wood', 0, 0.08 + i * rowH, 0, W - 0.08, 0.015, D - 0.02);
  root.add(body.build());

  let top: THREE.Group | null = null;
  let tray: THREE.Group | null = null;
  for (let i = 0; i < rows; i++) {
    const y0 = 0.08 + i * rowH;
    const m = new ModelBuilder(light);
    m.c('wood', 0, y0 + rowH / 2, -D / 2 + 0.015, W - 0.1, rowH - 0.025, 0.03);
    for (const kx of [-0.25, 0.25])
      m.c('brass', kx * W, y0 + rowH / 2, -D / 2 - 0.012, 0.08, 0.02, 0.02);
    // Shallow tray near the top of the drawer, so what's inside shows from standing height.
    const floorY = y0 + rowH - DRAWER_DEPTH;
    const wallH = DRAWER_DEPTH - 0.02;
    m.c(0x3a2818, 0, floorY, 0.02, W - 0.14, 0.02, D - 0.08);
    for (const sx of [-1, 1])
      m.c('wood', sx * (W / 2 - 0.08), floorY + wallH / 2, 0.02, 0.015, wallH, D - 0.08);
    m.c('wood', 0, floorY + wallH / 2, D / 2 - 0.05, W - 0.14, wallH, 0.015);
    const g = m.build();
    root.add(g);
    if (i === rows - 1) {
      top = g;
      tray = new THREE.Group();
      tray.position.set(0, y0 + rowH - DRAWER_DEPTH + 0.01, 0.02);
      g.add(tray);
    }
  }
  return {
    root,
    tray,
    trayW: W - 0.18,
    trayD: D - 0.12,
    pose: (t) => {
      if (top) top.position.z = -t * FURNITURE_ANIM.drawerTravel;
    },
  };
}

function tv(
  W: number,
  H: number,
  D: number,
  light: LightFn,
  screen: StaticTexture,
): Omit<FurnitureView, 'info'> {
  const root = new THREE.Group();
  const cab = 0.5;
  const body = new ModelBuilder(light);
  // Wooden cabinet the set stands on, with doors that open.
  body.c('wood', 0, 0.02, 0, W, 0.04, D);
  body.c('wood', 0, cab - 0.02, 0, W, 0.04, D);
  for (const sx of [-1, 1]) body.c('wood', sx * (W / 2 - 0.02), cab / 2, 0, 0.04, cab, D);
  body.c('wood', 0, cab / 2, D / 2 - 0.01, W - 0.04, cab, 0.02);
  body.c(DARK, 0, cab / 2, D / 2 - 0.025, W - 0.08, cab - 0.08, 0.01);
  // The set: plastic body, bezel, a control strip with knobs.
  const top = H - cab;
  body.c(PLASTIC, 0, cab + top / 2, 0.04, W - 0.12, top - 0.04, D - 0.12);
  body.c(PLASTIC, 0, cab + top / 2, -D / 2 + 0.07, W - 0.08, top, 0.04);
  body.c(0x222226, 0.33 * W, cab + top / 2, -D / 2 + 0.045, 0.16, top - 0.1, 0.01);
  for (const ky of [0.65, 0.4])
    body.c('metal', 0.33 * W, cab + top * ky, -D / 2 + 0.035, 0.05, 0.05, 0.02);
  root.add(body.build());

  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 0.56, top * 0.72),
    new THREE.MeshBasicMaterial({ map: screen.texture }),
  );
  glass.position.set(-0.08 * W, cab + top / 2, -D / 2 + 0.044);
  glass.rotation.y = Math.PI;
  root.add(glass);

  // Rabbit ears.
  for (const s of [-1, 1]) {
    const rod = new ModelBuilder(light).c('metal', 0, 0.22, 0, 0.012, 0.44, 0.012).build();
    rod.position.set(0.05 * s, H - 0.02, 0.05);
    rod.rotation.z = -s * 0.45;
    root.add(rod);
  }

  const doors: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const dw = W / 2 - 0.03;
    const m = new ModelBuilder(light);
    m.c('wood', s * (dw / 2 + 0.01), cab / 2, -D / 2 + 0.01, dw, cab - 0.08, 0.02);
    m.c('brass', s * 0.05, cab / 2, -D / 2 - 0.005, 0.02, 0.06, 0.02);
    const h = hinge(s * (W / 2 - 0.02), 0, -D / 2, m.build());
    root.add(h);
    doors.push(h);
  }
  const tray = new THREE.Group();
  tray.position.set(0, 0.04, 0);
  root.add(tray);
  return {
    root,
    tray,
    trayW: W - 0.14,
    trayD: D - 0.14,
    pose: (t) => {
      doors[0]!.rotation.y = t * FURNITURE_ANIM.swing;
      doors[1]!.rotation.y = -t * FURNITURE_ANIM.swing;
    },
  };
}

function painting(W: number, H: number, D: number, light: LightFn): Omit<FurnitureView, 'info'> {
  const root = new THREE.Group();
  // The wall safe behind the painting.
  const sw = 0.6;
  const sh = 0.5;
  const back = D / 2;
  const safe = new ModelBuilder(light);
  safe.c(0x0b0b0d, 0, H / 2, back - 0.001, sw - 0.04, sh - 0.04, 0.002);
  safe.c('steel', 0, H / 2 - sh / 2 + 0.02, back - 0.06, sw - 0.04, 0.02, 0.12);
  root.add(safe.build());
  const door = new ModelBuilder(light);
  door.c('safe', 0, H / 2, back - 0.008, sw - 0.04, sh - 0.04, 0.012, { uv: 'fit' });
  const safeDoor = hinge(-sw / 2 + 0.02, H / 2, back, door.build());
  root.add(safeDoor);

  const frame = new ModelBuilder(light);
  const f = 0.06;
  frame.c('brass', 0, H - f / 2, 0, W, f, D);
  frame.c('brass', 0, f / 2, 0, W, f, D);
  frame.c('brass', -W / 2 + f / 2, H / 2, 0, f, H - 2 * f, D);
  frame.c('brass', W / 2 - f / 2, H / 2, 0, f, H - 2 * f, D);
  frame.c('picture', 0, H / 2, 0.005, W - 2 * f, H - 2 * f, D - 0.02, { uv: 'fit' });
  const pic = hinge(-W / 2, 0, back, frame.build());
  root.add(pic);

  const tray = new THREE.Group();
  tray.position.set(0, H / 2 - sh / 2 + 0.03, back - 0.06);
  root.add(tray);
  return {
    root,
    tray,
    trayW: sw - 0.1,
    trayD: 0.1,
    pose: (t) => {
      pic.rotation.y = Math.min(1, t * 2) * FURNITURE_ANIM.swing * 0.9;
      safeDoor.rotation.y = Math.max(0, t * 2 - 1) * FURNITURE_ANIM.swing;
    },
  };
}

function rug(W: number, D: number, light: LightFn): Omit<FurnitureView, 'info'> {
  const m = new ModelBuilder(light);
  m.c('rug', 0, 0.01, 0, W, 0.02, D, { uv: 'fit', segment: 0.5 });
  for (const s of [-1, 1]) m.c(0xe8e0c8, s * (W / 2 + 0.04), 0.006, 0, 0.08, 0.012, D - 0.1);
  return { root: m.build(), tray: null, trayW: 0, trayD: 0, pose: () => {} };
}

function plain(
  W: number,
  H: number,
  D: number,
  color: number,
  light: LightFn,
): Omit<FurnitureView, 'info'> {
  const m = new ModelBuilder(light).c(color, 0, H / 2, 0, W, H, D);
  return { root: m.build(), tray: null, trayW: 0, trayD: 0, pose: () => {} };
}

/** Builds the model for one piece of furniture, lit by its room's lamp. */
export function buildFurniture(
  f: FurnitureInfo,
  roomLight: LightFn,
  screen: StaticTexture,
): FurnitureView {
  const b = f.box;
  const sideways = Math.abs(Math.sin(f.facing)) > 0.5;
  const W = sideways ? b.max.z - b.min.z : b.max.x - b.min.x;
  const D = sideways ? b.max.x - b.min.x : b.max.z - b.min.z;
  const H = b.max.y - b.min.y;
  const origin = new THREE.Vector3((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2);
  const light = placedLight(roomLight, origin, f.facing);
  let v: Omit<FurnitureView, 'info'>;
  switch (f.kind) {
    case 'drawers':
      v = drawers(W, H, D, light);
      break;
    case 'tv':
      v = tv(W, H, D, light, screen);
      break;
    case 'painting':
      v = painting(W, H, D, light);
      break;
    case 'rug':
      v = rug(W, D, light);
      break;
    case 'extinguisher':
      v = { root: extinguisherModel(W, H, D), tray: null, trayW: 0, trayD: 0, pose: () => {} };
      break;
    case 'outlet': {
      const m = new ModelBuilder(light).c('outlet', 0, H / 2, 0, W, H, D, { uv: 'fit' });
      v = { root: m.build(), tray: null, trayW: 0, trayD: 0, pose: () => {} };
      break;
    }
    default:
      v = plain(W, H, D, (FURNITURE[f.kind] as { color: number }).color, light);
  }
  v.root.position.copy(origin);
  v.root.rotation.y = f.facing;
  return { info: f, ...v };
}

/** Largest an item is drawn in a container, as a multiple of its floor size. */
const TRAY_MAX_SCALE = 1.4;
/** Widest an item is drawn in a container, metres, when it has the row to itself. */
const TRAY_ITEM_MAX = 0.28;

/**
 * Puts item models in a container's tray at the given world spots, which are
 * where they sit once the container is fully open. `open` is its current pose.
 */
export function fillTray(
  view: FurnitureView,
  kinds: readonly ItemKind[],
  spots: readonly Vec3[],
  open: number,
): void {
  const tray = view.tray;
  if (!tray) return;
  tray.clear();
  if (kinds.length === 0) return;
  view.pose(1);
  view.root.updateMatrixWorld(true);
  let gap = TRAY_ITEM_MAX;
  for (let i = 1; i < spots.length; i++)
    gap = Math.min(gap, Math.hypot(spots[i]!.x - spots[i - 1]!.x, spots[i]!.z - spots[i - 1]!.z));
  const room = Math.min(gap, view.trayD) * 0.9;
  kinds.forEach((k, i) => {
    const m = itemModel(k);
    const size = footprint(m) || 0.1;
    m.scale.setScalar(Math.min(TRAY_MAX_SCALE, room / size));
    const p = spots[i]!;
    m.position.copy(tray.worldToLocal(new THREE.Vector3(p.x, p.y, p.z)));
    m.position.y = 0;
    m.rotation.y = ((i * 37) % 30) * 0.01 - 0.15;
    tray.add(m);
  });
  view.pose(open);
}
