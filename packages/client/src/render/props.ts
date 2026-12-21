import * as THREE from 'three';
import { at, blob, limb, roundedBox, shaded } from './shapes.ts';
import type { Skin } from './models.ts';

/**
 * Rounded models for gadgets and trap parts: propane tank, proximity mine,
 * plastic explosive, battery, lockpick, snippers, the wall fire extinguisher
 * and rockets in flight. Item models lie on the floor centred on the origin.
 */

const C = {
  propane: 0x2f6fc0,
  steel: 0xb8bcc4,
  dark: 0x26282c,
  red: 0xc41e1e,
  olive: 0x4a5a2a,
  putty: 0xd8d0a0,
  brass: 0xd0a040,
  copper: 0xb06030,
  green: 0x40a040,
  black: 0x111114,
  white: 0xeeeeee,
  yellow: 0xe0c020,
};

function box(skin: Skin, w: number, h: number, d: number, r: number): THREE.Mesh {
  return shaded(roundedBox(w, h, d, Math.min(r, w / 2, h / 2, d / 2) * 0.99, 1), skin);
}

/** Upright cylinder standing on y = 0 at its centre. */
function can(skin: Skin, r0: number, r1: number, h: number, sides = 12): THREE.Mesh {
  return shaded(limb(r0, r1, h, sides).translate(0, h, 0), skin);
}

type Build = (g: THREE.Group) => void;

const PROPS: Record<string, Build> = {
  propaneTank: (g) => {
    // A camping cylinder lying on its side: blue body, domed ends, brass valve.
    const body = shaded(limb(0.06, 0.06, 0.2, 12), C.propane);
    g.add(at(body, -0.1, 0.06, 0, 0, 0, Math.PI / 2));
    g.add(at(shaded(blob(0.06, 0.06, 0.06, 12, 6), C.propane), -0.1, 0.06, 0));
    g.add(at(shaded(blob(0.06, 0.06, 0.06, 12, 6), C.propane), 0.1, 0.06, 0));
    g.add(at(shaded(limb(0.035, 0.035, 0.012, 10), C.steel), 0.17, 0.06, 0, 0, 0, Math.PI / 2));
    g.add(at(shaded(limb(0.012, 0.012, 0.04, 8), C.brass), 0.2, 0.06, 0, 0, 0, Math.PI / 2));
    g.add(at(box(C.white, 0.08, 0.002, 0.05, 0.001), 0, 0.12, 0));
  },
  proxMineTrap: (g) => {
    // Squat olive disc with a sensor dome and a red light.
    g.add(can(C.olive, 0.11, 0.12, 0.05, 14));
    g.add(at(shaded(limb(0.1, 0.1, 0.01, 14), C.dark), 0, 0.06, 0));
    g.add(at(shaded(blob(0.035, 0.025, 0.035, 10, 5), C.steel), 0, 0.06, 0));
    g.add(at(shaded(blob(0.012, 0.012, 0.012, 6, 4), C.red), 0.06, 0.058, 0.03));
    for (let i = 0; i < 3; i++)
      g.add(
        at(
          box(C.dark, 0.02, 0.03, 0.02, 0.005),
          Math.cos(i * 2.1) * 0.11,
          0.01,
          Math.sin(i * 2.1) * 0.11,
        ),
      );
  },
  explosive: (g) => {
    // Putty bricks taped together, wires to a little timer.
    for (const z of [-0.035, 0.035]) g.add(at(box(C.putty, 0.18, 0.05, 0.06, 0.01), 0, 0.025, z));
    for (const x of [-0.05, 0.05]) g.add(at(box(C.black, 0.02, 0.054, 0.13, 0.003), x, 0.027, 0));
    g.add(at(box(C.dark, 0.05, 0.02, 0.04, 0.004), 0, 0.06, 0));
    g.add(at(box(C.red, 0.03, 0.002, 0.015, 0.001), 0, 0.071, 0));
  },
  battery: (g) => {
    g.add(at(shaded(limb(0.03, 0.03, 0.12, 10), C.green), -0.06, 0.03, 0, 0, 0, Math.PI / 2));
    g.add(at(shaded(limb(0.031, 0.031, 0.03, 10), C.black), 0.03, 0.03, 0, 0, 0, Math.PI / 2));
    g.add(at(shaded(limb(0.01, 0.01, 0.012, 8), C.steel), 0.06, 0.03, 0, 0, 0, Math.PI / 2));
  },
  lockpick: (g) => {
    // A little leather wallet with two picks sticking out.
    g.add(at(box(0x5a3a22, 0.1, 0.015, 0.06, 0.006), -0.02, 0.008, 0));
    g.add(at(box(C.steel, 0.09, 0.004, 0.006, 0.002), 0.06, 0.012, -0.012));
    g.add(at(box(C.steel, 0.08, 0.004, 0.006, 0.002), 0.055, 0.012, 0.012));
    g.add(at(box(C.steel, 0.006, 0.004, 0.015, 0.002), 0.1, 0.012, -0.018));
  },
  cookedChicken: (g) => {
    // A roast chicken on its back, drumsticks in the air.
    const roast = 0xb8702a;
    g.add(at(shaded(blob(0.09, 0.06, 0.12, 10, 6), roast), 0, 0.06, 0));
    for (const s of [-1, 1]) {
      g.add(at(shaded(blob(0.035, 0.035, 0.06, 6, 5), 0xa05a20), s * 0.06, 0.1, 0.07, -0.7));
      g.add(at(shaded(limb(0.01, 0.008, 0.05, 6), 0xf0e8d8), s * 0.06, 0.15, 0.11, -0.9));
    }
    for (const s of [-1, 1])
      g.add(at(shaded(blob(0.03, 0.02, 0.06, 6, 4), 0xa05a20), s * 0.09, 0.07, -0.02));
  },
  snippers: (g) => {
    // Wire cutters: red handles, steel jaws.
    for (const s of [-1, 1]) {
      g.add(at(box(0xc04040, 0.12, 0.016, 0.02, 0.008), -0.05, 0.01, s * 0.02, 0, s * 0.15, 0));
      g.add(at(box(C.steel, 0.05, 0.012, 0.014, 0.004), 0.05, 0.01, s * 0.006, 0, -s * 0.1, 0));
    }
    g.add(at(shaded(blob(0.012, 0.01, 0.012, 8, 4), C.steel), 0.02, 0.012, 0));
  },
};

const templates = new Map<string, THREE.Group>();

export function hasPropModel(kind: string): boolean {
  return kind in PROPS;
}

/** A fresh copy of a prop's model. */
export function propModel(kind: string): THREE.Group {
  let t = templates.get(kind);
  if (!t) {
    t = new THREE.Group();
    PROPS[kind]?.(t);
    templates.set(kind, t);
  }
  return t.clone();
}

/**
 * Wall fire extinguisher in its furniture frame: bottom at y = 0, wall at +z,
 * front towards -z, fitting `w` x `h` x `d`.
 */
export function extinguisherModel(w: number, h: number, d: number): THREE.Group {
  const g = new THREE.Group();
  const r = Math.min(w, d) * 0.38;
  const z = d / 2 - r - 0.03;
  // Wall bracket.
  g.add(at(box(C.dark, w * 0.6, 0.04, 0.03, 0.01), 0, h * 0.55, d / 2 - 0.015));
  g.add(at(box(C.dark, 0.03, h * 0.5, 0.012, 0.005), 0, h * 0.4, d / 2 - 0.006));
  // Red cylinder with a domed top, a black base ring and a white label.
  const bodyH = h * 0.72;
  g.add(at(can(C.red, r, r, bodyH, 14), 0, 0.02, z));
  g.add(at(shaded(blob(r, r * 0.6, r, 14, 6), C.red), 0, 0.02 + bodyH, z));
  g.add(at(can(C.black, r * 1.03, r * 1.03, 0.025, 14), 0, 0.01, z));
  g.add(at(box(C.white, r * 1.2, bodyH * 0.35, 0.01, 0.003), 0, bodyH * 0.45, z - r * 0.98));
  // Valve, handle and the black hose curling down the side.
  const top = 0.02 + bodyH + r * 0.55;
  g.add(at(can(C.steel, 0.02, 0.02, 0.05, 8), 0, top - 0.01, z));
  g.add(at(box(C.black, 0.12, 0.015, 0.03, 0.006), 0.03, top + 0.05, z, 0, 0, -0.2));
  g.add(at(box(C.yellow, 0.006, 0.03, 0.006, 0.002), -0.025, top + 0.03, z - 0.02));
  const hose = shaded(limb(0.012, 0.014, bodyH * 0.8, 6), C.black);
  g.add(at(hose, r + 0.015, top, z - 0.01, 0, 0, 0.05));
  g.add(at(shaded(limb(0.02, 0.03, 0.06, 8), C.black), r + 0.02, top - bodyH * 0.8, z - 0.01));
  return g;
}

/** A rocket in flight, nose towards -z. */
export function rocketModel(): THREE.Group {
  const g = new THREE.Group();
  const tube = shaded(limb(0.04, 0.04, 0.32, 10), C.olive);
  g.add(at(tube, 0, 0, -0.16, -Math.PI / 2, 0, 0));
  const nose = shaded(limb(0.005, 0.04, 0.16, 10), C.red);
  g.add(at(nose, 0, 0, -0.32, -Math.PI / 2, 0, 0));
  g.add(at(shaded(limb(0.04, 0.04, 0.02, 10), C.yellow), 0, 0, -0.14, -Math.PI / 2, 0, 0));
  for (let i = 0; i < 4; i++) {
    const fin = box(C.dark, 0.004, 0.08, 0.08, 0.002);
    const a = (i * Math.PI) / 2;
    g.add(at(fin, Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.12, 0, 0, a + Math.PI / 2));
  }
  return g;
}
