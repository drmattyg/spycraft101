import * as THREE from 'three';
import { at, blob, limb, roundedBox, shaded } from './shapes.ts';
import type { Skin } from './models.ts';
import { customTexture } from './textures.ts';

/**
 * Rounded models for items, gadgets and trap parts, the wall fire extinguisher and rockets in
 * flight. Item models lie on the floor centred on the origin, a bit bigger than life so you can
 * tell what they are from across a room. Labels (TOP SECRET, CHILI) are painted on.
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

/** A painted label: background colour, big text, optional small line under it. */
function label(text: string, bg: string, fg: string, sub = ''): THREE.Texture {
  return customTexture(`label:${text}:${bg}:${sub}`, 128, 64, (g) => {
    const c = g.ctx;
    c.fillStyle = bg;
    c.fillRect(0, 0, 128, 64);
    c.strokeStyle = fg;
    c.lineWidth = 3;
    c.strokeRect(4, 4, 120, 56);
    c.fillStyle = fg;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `900 ${Math.min(30, 220 / text.length)}px Impact, 'Arial Black', sans-serif`;
    c.fillText(text, 64, sub ? 26 : 33);
    if (sub) {
      c.font = "bold 12px 'Arial Black', sans-serif";
      c.fillText(sub, 64, 48);
    }
  });
}

/** A box whose top face shows `top` (a label texture). */
function labelled(skin: Skin, top: THREE.Texture, w: number, h: number, d: number, r: number) {
  return shaded(roundedBox(w, h, d, Math.min(r, w / 2, h / 2, d / 2) * 0.99, 1), [
    skin,
    skin,
    top,
    skin,
    skin,
    skin,
  ]);
}

/** A ring lying flat (key fobs, tape spools, wire coils). */
function ring(skin: Skin, r: number, tube: number, sides = 16): THREE.Mesh {
  const g = new THREE.TorusGeometry(r, tube, 6, sides);
  g.rotateX(Math.PI / 2);
  return shaded(g, skin);
}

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
  key: (g) => {
    // A big brass key on a ring with a red tag.
    g.add(at(ring(C.brass, 0.035, 0.009), -0.07, 0.01, 0));
    g.add(at(box(C.brass, 0.12, 0.014, 0.018, 0.006), 0.02, 0.01, 0));
    for (const [x, d] of [
      [0.05, 0.03],
      [0.07, 0.02],
      [0.075, 0.035],
    ] as const)
      g.add(at(box(C.brass, 0.012, 0.012, d, 0.004), x, 0.01, d / 2));
    g.add(at(box(C.red, 0.05, 0.006, 0.03, 0.006), -0.12, 0.004, 0.02, 0, 0.4, 0));
  },
  pipe: (g) => {
    // A lead pipe with threaded collars at both ends.
    g.add(at(shaded(limb(0.022, 0.022, 0.38, 10), 0x8a8f96), -0.19, 0.022, 0, 0, 0, Math.PI / 2));
    for (const x of [-0.19, 0.17])
      g.add(at(shaded(limb(0.03, 0.03, 0.04, 10), 0x6a6f76), x, 0.03, 0, 0, 0, Math.PI / 2));
  },
  ammo: (g) => {
    // Olive ammo can with a handle and a yellow stencil, bullets peeking out.
    g.add(
      at(labelled(C.olive, label('AMMO', '#4a5a2a', '#f0d040'), 0.18, 0.1, 0.1, 0.01), 0, 0.05, 0),
    );
    g.add(at(box(C.dark, 0.08, 0.012, 0.016, 0.005), 0, 0.106, 0));
    for (let i = 0; i < 3; i++)
      g.add(
        at(
          shaded(limb(0.008, 0.008, 0.04, 6), C.brass),
          0.1,
          0.03 + i * 0.022,
          0.02,
          0,
          0,
          Math.PI / 2,
        ),
      );
  },
  string: (g) => {
    // A ball of twine with a loose end.
    g.add(at(shaded(blob(0.05, 0.045, 0.05, 10, 7), 0xe8e4d8), 0, 0.045, 0));
    for (const r of [0, 0.8, 1.6])
      g.add(at(ring(0xc8b890, 0.05, 0.004), 0, 0.045, 0, r, r * 0.7, 0));
    g.add(at(box(0xe8e4d8, 0.12, 0.004, 0.004, 0.002), 0.1, 0.004, 0.02, 0, 0.3, 0));
  },
  springSnap: (g) => {
    // A rat trap: wooden base, steel bar, a coiled spring.
    g.add(at(box(0x9a6a3a, 0.2, 0.02, 0.1, 0.006), 0, 0.01, 0));
    g.add(at(box(C.steel, 0.12, 0.008, 0.08, 0.003), 0.02, 0.026, 0));
    g.add(at(ring(C.steel, 0.018, 0.005, 10), -0.05, 0.03, 0, 0, 0, Math.PI / 2));
    g.add(at(box(C.yellow, 0.03, 0.012, 0.03, 0.004), 0.06, 0.028, 0));
  },
  scanner: (g) => {
    // Handheld scanner: teal body, green radar screen, antenna with a red tip.
    g.add(at(labelled(0x30a0c0, radarFace(), 0.1, 0.04, 0.17, 0.012), 0, 0.02, 0));
    g.add(at(shaded(limb(0.004, 0.004, 0.08, 6), C.dark), 0.03, 0.04, 0.08, Math.PI / 2.5, 0, 0));
    g.add(at(shaded(blob(0.009, 0.009, 0.009, 6, 4), C.red), 0.03, 0.06, 0.12));
  },
  armor: (g) => {
    // A flak vest lying flat: two chest plates, shoulder straps, a POLICE-style patch.
    const vest = 0x3a4550;
    g.add(
      at(labelled(vest, label('ARMOR', '#2a333c', '#e8e8e8'), 0.3, 0.05, 0.34, 0.03), 0, 0.025, 0),
    );
    for (const x of [-0.09, 0.09]) g.add(at(box(0x2a333c, 0.06, 0.03, 0.12, 0.01), x, 0.03, -0.2));
    for (const z of [-0.13, 0.14]) g.add(at(box(C.black, 0.32, 0.012, 0.03, 0.005), 0, 0.054, z));
    g.add(at(shaded(blob(0.06, 0.02, 0.04, 8, 4), 0x2a333c), 0, 0.02, -0.17));
  },
  rigTrap: (g) => {
    // A jury-rigged bundle: box, wires, a blinking red light.
    g.add(at(box(0x6a4a2a, 0.16, 0.08, 0.12, 0.01), 0, 0.04, 0));
    g.add(at(box(C.putty, 0.08, 0.04, 0.06, 0.01), 0.02, 0.1, 0));
    g.add(at(shaded(blob(0.015, 0.015, 0.015, 6, 4), C.red), -0.05, 0.095, 0.03));
    for (const [c, z] of [
      [C.red, -0.03],
      [0x2060e0, 0],
      [C.yellow, 0.03],
    ] as const)
      g.add(at(ring(c, 0.04, 0.003, 10), 0.05, 0.08, z, Math.PI / 2, 0, 0));
  },
  mcguffinDetector: (g) => {
    // A brass pocket compass with a big red needle and a little dish antenna.
    g.add(at(can(C.brass, 0.06, 0.065, 0.025, 16), 0, 0, 0));
    g.add(at(shaded(limb(0.052, 0.052, 0.002, 16), C.white), 0, 0.027, 0));
    g.add(at(box(C.red, 0.08, 0.004, 0.014, 0.002), 0.01, 0.03, 0, 0, 0.5, 0));
    g.add(at(shaded(blob(0.008, 0.006, 0.008, 6, 4), C.dark), 0, 0.032, 0));
    g.add(at(shaded(limb(0.004, 0.004, 0.05, 6), C.steel), 0, 0.075, -0.06));
    g.add(at(shaded(blob(0.025, 0.008, 0.025, 10, 4), C.steel), 0, 0.08, -0.06, 0.6, 0, 0));
  },
  gizmo: (g) => {
    // A gold gadget with dials, a glowing bulb and a spring antenna.
    g.add(at(box(0xe8c040, 0.14, 0.1, 0.12, 0.02), 0, 0.05, 0));
    g.add(at(shaded(blob(0.03, 0.03, 0.03, 10, 6), 0x60ffe0), 0, 0.11, 0));
    for (const x of [-0.04, 0.04])
      g.add(at(shaded(limb(0.015, 0.015, 0.01, 10), C.red), x, 0.06, -0.06, Math.PI / 2, 0, 0));
    g.add(at(shaded(limb(0.004, 0.004, 0.1, 6), C.steel), 0.05, 0.2, 0.04));
    g.add(at(shaded(blob(0.012, 0.012, 0.012, 6, 4), C.red), 0.05, 0.2, 0.04));
  },
  nuclearCodes: (g) => {
    // The football: black briefcase with a radiation sign and a gold handle.
    g.add(at(labelled(0x2a2a30, radiation(), 0.3, 0.08, 0.22, 0.015), 0, 0.04, 0));
    g.add(at(ring(0xe8c040, 0.03, 0.007, 10), 0, 0.04, -0.13, Math.PI / 2, 0, 0));
    for (const x of [-0.1, 0.1]) g.add(at(box(0xe8c040, 0.025, 0.02, 0.01, 0.003), x, 0.07, -0.11));
  },
  tape: (g) => {
    // A VHS tape marked TOP SECRET.
    g.add(
      at(
        labelled(0x202024, label('TOP SECRET', '#f4f0e0', '#c01818'), 0.19, 0.025, 0.11, 0.004),
        0,
        0.0125,
        0,
      ),
    );
    // The spools show through the back edge.
    for (const x of [-0.045, 0.045]) g.add(at(ring(0xe8e8e8, 0.02, 0.004, 10), x, 0.02, 0.05));
  },
  chiliRecipe: (g) => {
    // A recipe card with a chili pepper on it.
    g.add(
      at(
        labelled(
          0xf2e8c8,
          label('CHILI', '#f6eed0', '#b02010', 'BEST DAMN RECIPE'),
          0.16,
          0.006,
          0.11,
          0.002,
        ),
        0,
        0.003,
        0,
      ),
    );
    // A real chili pepper lies beside the card.
    g.add(at(shaded(limb(0.014, 0.004, 0.09, 8), C.red), 0.05, 0.014, 0.09, 0, 0.3, Math.PI / 2.2));
    g.add(at(shaded(limb(0.004, 0.004, 0.02, 6), C.green), 0.005, 0.018, 0.08, 0, 0.3, -0.5));
  },
  bearTrap: (g) => {
    // Sprung open flat: two half-moon steel jaws lined with teeth pointing up, a yellow
    // trigger plate in the middle, a chain to a stake.
    const jaw = 0x8a8e96;
    const R = 0.15;
    for (const s of [-1, 1]) {
      const arc = new THREE.TorusGeometry(R, 0.012, 6, 14, Math.PI);
      arc.rotateX(Math.PI / 2);
      if (s < 0) arc.rotateY(Math.PI);
      g.add(at(shaded(arc, jaw), 0, 0.012, 0));
      for (let i = 1; i < 10; i++) {
        const a = (i / 10) * Math.PI;
        const x = Math.cos(a) * R;
        const z = Math.sin(a) * R * s;
        g.add(at(shaded(limb(0.001, 0.014, 0.04, 4).translate(0, 0.04, 0), 0xd8dce4), x, 0.012, z));
      }
    }
    g.add(at(box(jaw, R * 2 + 0.06, 0.016, 0.03, 0.006), 0, 0.008, 0));
    for (const s of [-1, 1]) g.add(at(ring(jaw, 0.03, 0.008, 10), s * (R + 0.03), 0.012, 0));
    g.add(at(shaded(limb(0.05, 0.05, 0.01, 14), C.yellow), 0, 0.025, 0));
    for (let i = 0; i < 4; i++)
      g.add(
        at(
          ring(C.steel, 0.012, 0.003, 8),
          R + 0.08 + i * 0.022,
          0.005,
          0.02,
          0,
          0,
          i % 2 ? Math.PI / 2 : 0,
        ),
      );
    g.add(at(shaded(limb(0.012, 0.002, 0.08, 6), C.dark), R + 0.18, 0.07, 0.02));
  },
  propaneTrap: (g) => {
    // A propane tank wired to a red striker box with a fuse.
    PROPS.propaneTank!(g);
    g.add(at(box(C.red, 0.06, 0.05, 0.05, 0.008), -0.02, 0.025, 0.1));
    g.add(at(box(C.yellow, 0.03, 0.006, 0.03, 0.003), -0.02, 0.053, 0.1));
    g.add(at(ring(C.black, 0.05, 0.004, 10), 0.08, 0.06, 0.06, Math.PI / 2, 0.6, 0));
  },
  anvilTrap: (g) => {
    // A cartoon anvil: black iron with a pointy horn, a rope tied round the waist.
    const iron = 0x2a2c34;
    g.add(at(box(iron, 0.22, 0.05, 0.14, 0.01), 0, 0.025, 0));
    g.add(at(box(iron, 0.12, 0.07, 0.09, 0.01), 0, 0.085, 0));
    g.add(at(box(iron, 0.3, 0.06, 0.15, 0.012), 0.02, 0.15, 0));
    const horn = shaded(limb(0.06, 0.005, 0.16, 10, 0.8), iron);
    g.add(at(horn, -0.13, 0.15, 0, 0, 0, -Math.PI / 2));
    g.add(at(ring(0xc8a868, 0.075, 0.008, 12), 0, 0.09, 0, 0, 0, 0));
    g.add(at(box(0xe8e8f0, 0.08, 0.002, 0.05, 0.002), 0.06, 0.181, 0));
  },
  trapUpgrade: (g) => {
    // A general-purpose gizmo: chrome box, green up-arrow screen, a coil, knobs and a bulb.
    g.add(at(labelled(0x6a7a8a, upArrow(), 0.14, 0.06, 0.12, 0.012), 0, 0.03, 0));
    for (let i = 0; i < 4; i++)
      g.add(at(ring(C.copper, 0.022, 0.005, 10), 0.09, 0.025 + i * 0.012, 0));
    for (const [x, c] of [
      [-0.04, C.red],
      [0.0, C.yellow],
    ] as const)
      g.add(at(shaded(limb(0.01, 0.01, 0.015, 8), c), x, 0.075, -0.07, Math.PI / 2, 0, 0));
    g.add(at(shaded(limb(0.004, 0.004, 0.06, 6), C.steel), -0.05, 0.12, 0.04));
    g.add(at(shaded(blob(0.014, 0.014, 0.014, 8, 5), 0x80ffd0), -0.05, 0.125, 0.04));
  },
  proxMine: (g) => {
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

function radarFace(): THREE.Texture {
  return customTexture('radar', 64, 64, (g) => {
    const c = g.ctx;
    c.fillStyle = '#0a2a14';
    c.fillRect(0, 0, 64, 64);
    c.strokeStyle = '#60ff90';
    c.lineWidth = 2;
    for (const r of [8, 18, 28]) {
      c.beginPath();
      c.arc(32, 32, r, 0, Math.PI * 2);
      c.stroke();
    }
    c.fillStyle = '#ff4040';
    c.beginPath();
    c.arc(44, 22, 4, 0, Math.PI * 2);
    c.fill();
  });
}

function upArrow(): THREE.Texture {
  return customTexture('upArrow', 64, 64, (g) => {
    const c = g.ctx;
    c.fillStyle = '#0a2a14';
    c.fillRect(0, 0, 64, 64);
    c.fillStyle = '#60ff90';
    c.beginPath();
    c.moveTo(32, 8);
    c.lineTo(54, 32);
    c.lineTo(40, 32);
    c.lineTo(40, 56);
    c.lineTo(24, 56);
    c.lineTo(24, 32);
    c.lineTo(10, 32);
    c.closePath();
    c.fill();
  });
}

function radiation(): THREE.Texture {
  return customTexture('radiation', 64, 64, (g) => {
    const c = g.ctx;
    c.fillStyle = '#2a2a30';
    c.fillRect(0, 0, 64, 64);
    c.fillStyle = '#f0d020';
    c.beginPath();
    c.arc(32, 32, 24, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#111';
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 - Math.PI / 2;
      c.beginPath();
      c.moveTo(32, 32);
      c.arc(32, 32, 20, a - 0.5, a + 0.5);
      c.fill();
    }
    c.fillStyle = '#f0d020';
    c.beginPath();
    c.arc(32, 32, 6, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#111';
    c.beginPath();
    c.arc(32, 32, 4, 0, Math.PI * 2);
    c.fill();
  });
}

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

/** How each trap level looks: level 1 is loud and blinks, level 3 is small, dark and quiet. */
export const TRAP_LOOK = {
  /** Model scale per level. */
  scale: [1.3, 1, 0.85],
  /** Colour multiplier per level (darker blends in). */
  shade: [1, 0.75, 0.5],
  /** Blink period of the level-1 warning light, ms. */
  blinkMs: 600,
};

/**
 * A placed trap at a level, standing on y = 0 (mines: facing +y, to be turned to the wall).
 * Level 1 wears a big blinking warning light; call blinkTraps() each frame to flash it.
 */
export function trapModel(kind: string, level: number): THREE.Group {
  const g = new THREE.Group();
  const body = propModel(kind);
  const L = Math.max(1, Math.min(3, level)) - 1;
  const k = TRAP_LOOK.shade[L]!;
  if (k !== 1)
    body.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const darker = (m: THREE.Material) => {
        const d = m.clone() as THREE.MeshBasicMaterial;
        d.color.multiplyScalar(k);
        return d;
      };
      o.material = Array.isArray(o.material) ? o.material.map(darker) : darker(o.material);
    });
  g.add(body);
  g.scale.setScalar(TRAP_LOOK.scale[L]!);
  if (L === 0) {
    const top = new THREE.Box3().setFromObject(body).max.y;
    g.add(at(shaded(limb(0.02, 0.025, 0.02, 8), C.dark), 0, top + 0.02, 0));
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 10, 6),
      new THREE.MeshBasicMaterial({ color: 0xff2020 }),
    );
    bulb.position.y = top + 0.04;
    bulb.userData.blink = true;
    g.add(bulb);
    // A soft red halo so it catches the eye across the room.
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 10, 6),
      new THREE.MeshBasicMaterial({
        color: 0xff3030,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.position.y = bulb.position.y;
    halo.userData.blink = true;
    g.add(halo);
  }
  return g;
}

/** Flash every level-1 warning light under `root`. */
export function blinkTraps(root: THREE.Object3D, now: number): void {
  const on = now % TRAP_LOOK.blinkMs < TRAP_LOOK.blinkMs / 2;
  root.traverse((o) => {
    if (o.userData.blink) o.visible = on;
  });
}
(window as any).__blink = blinkTraps;
