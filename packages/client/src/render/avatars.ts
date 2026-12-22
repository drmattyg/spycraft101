import * as THREE from 'three';
import { TUNING, type AvatarId, type ItemKind, type WeaponKind } from '@spycraft/shared';
import { itemModel, propLight, skinMaterial, type Skin } from './models.ts';
import { blob, limb, roundedBox } from './shapes.ts';
import { customTexture, texture, type Painter } from './textures.ts';

/**
 * Jointed spies built in code from rounded shapes: tapered limbs, rounded torso and head,
 * a painted 128 px face, outfits made of coloured body zones plus extras (skirts, coat
 * tails, hats, glasses). Looks are data, so a new character is mostly a new LOOKS entry.
 *
 * The same rig can be drawn in several art styles (see ART_STYLES) so Matt can pick one:
 * 'n64' bakes shading into vertex colours like the rest of the world; 'toon' and 'comic'
 * use cel shading with ink outlines ('comic' also exaggerates proportions); 'glossy' uses
 * lit, shiny materials. Animation is procedural (walk cycle, breathing, gun hold, falling).
 */

export type ArtStyle = 'n64' | 'toon' | 'glossy' | 'comic';
export const ART_STYLES: Record<ArtStyle, string> = {
  n64: 'A. Retro N64 (baked shading)',
  toon: 'B. Cel-shaded cartoon',
  glossy: 'C. Glossy PS2-era',
  comic: 'D. Comic caricature',
};
/** The style the game draws spies in: Matt picked comic caricature (2026-12-21). */
export const GAME_ART_STYLE: ArtStyle = 'comic';

type Outfit = 'tux' | 'catsuit' | 'disco' | 'fembot' | 'trench' | 'mac';
type HairStyle = 'slick' | 'ponytail' | 'afroPuffs' | 'flip' | 'short';
type Footwear = 'shoes' | 'kneeBoots' | 'gogo' | 'platforms' | 'longShoes';

interface Look {
  skin: number;
  hair: number;
  hairStyle: HairStyle;
  lips: number;
  eyes: number;
  /** Eye shadow colour, or null for none. */
  shadow: number | null;
  outfit: Outfit;
  /** Main garment colour, the trim (lapels, belt, zip, halter), and a shirt if any. */
  cloth: number;
  trim: number;
  shirt: number | null;
  shoes: number;
  footwear: Footwear;
  /** Width multipliers: shoulders, waist, hips; bust size (0 = flat). */
  shoulders: number;
  waist: number;
  hips: number;
  bust: number;
  lashes: boolean;
  /** Stubble shadow on the jaw. */
  jaw: boolean;
  /** Nose size, 1 = normal. */
  nose: number;
  mustache: boolean;
  hat: null | { color: number; band: number };
  glasses: null | 'shades';
  /** A little beauty mark on the cheek. */
  mole: boolean;
}

const BASE: Look = {
  skin: 0xe2b48c,
  hair: 0x241810,
  hairStyle: 'short',
  lips: 0xa86a5a,
  eyes: 0x3a5a7a,
  shadow: null,
  outfit: 'tux',
  cloth: 0x16161e,
  trim: 0x050508,
  shirt: null,
  shoes: 0x060606,
  footwear: 'shoes',
  shoulders: 1,
  waist: 1,
  hips: 1,
  bust: 0,
  lashes: false,
  jaw: false,
  nose: 1,
  mustache: false,
  hat: null,
  glasses: null,
  mole: false,
};

/** Character looks (see docs/CONTENT.md). Unknown avatars fall back to Walther. */
export const LOOKS: Record<string, Look> = {
  walther: {
    ...BASE,
    hairStyle: 'slick',
    shirt: 0xf4f4f0,
    shoulders: 1.15,
    waist: 0.95,
    hips: 0.95,
    jaw: true,
  },
  ginger: {
    ...BASE,
    skin: 0xf2c9a2,
    hair: 0xd9531e,
    hairStyle: 'ponytail',
    lips: 0xc81830,
    eyes: 0x3a8a4a,
    shadow: 0x5a3c78,
    outfit: 'catsuit',
    cloth: 0x1a1a24,
    trim: 0xd4af37,
    shoes: 0x0a0a0c,
    footwear: 'kneeBoots',
    shoulders: 0.9,
    waist: 0.7,
    hips: 1.5,
    bust: 1.35,
    lashes: true,
  },
  foxy: {
    ...BASE,
    skin: 0x8a5a3a,
    hair: 0x1a1008,
    hairStyle: 'afroPuffs',
    lips: 0xb02050,
    eyes: 0x3a2410,
    shadow: 0xd0a020,
    outfit: 'disco',
    cloth: 0x2050c0,
    trim: 0xf0a020,
    shoes: 0xf0f0f0,
    footwear: 'platforms',
    shoulders: 0.92,
    waist: 0.68,
    hips: 1.55,
    bust: 1.3,
    lashes: true,
    mole: true,
  },
  fembot: {
    ...BASE,
    skin: 0xf6d6c0,
    hair: 0xf0d070,
    hairStyle: 'flip',
    lips: 0xe03070,
    eyes: 0x3070c0,
    shadow: 0x60a0e0,
    outfit: 'fembot',
    cloth: 0xf080b0,
    trim: 0xffffff,
    shoes: 0xffffff,
    footwear: 'gogo',
    shoulders: 0.9,
    waist: 0.66,
    hips: 1.45,
    bust: 1.4,
    lashes: true,
  },
  mcfly: {
    ...BASE,
    skin: 0xf0c8a0,
    hair: 0x111111,
    outfit: 'trench',
    cloth: 0x202024,
    trim: 0x111111,
    shirt: 0xf0f0e8,
    shoes: 0x111111,
    footwear: 'longShoes',
    shoulders: 1.0,
    waist: 1.0,
    hips: 1.0,
    nose: 2.4,
    hat: { color: 0x18181c, band: 0x050505 },
    glasses: 'shades',
  },
  inspector: {
    ...BASE,
    skin: 0xe8bc98,
    hair: 0x4a3420,
    outfit: 'mac',
    cloth: 0xb89a68,
    trim: 0x6a5030,
    shirt: 0xf0f0e8,
    shoes: 0x3a2414,
    shoulders: 1.05,
    waist: 1.05,
    hips: 1.0,
    nose: 1.4,
    mustache: true,
    hat: { color: 0x6a5a48, band: 0x2a2018 },
  },
};

/** Animation tuning. */
export const AVATAR_ANIM = {
  /** Stride phase per metre walked. */
  stride: 2.6,
  legSwing: 0.65,
  kneeBend: 0.9,
  armSwing: 0.5,
  bob: 0.045,
  /** Seconds to fall over when killed. */
  fall: 0.45,
  /** How quickly measured speed follows movement (per second). */
  speedSmoothing: 10,
};

/** Per-style geometry detail and proportions. */
const STYLE_SHAPE: Record<
  ArtStyle,
  { sides: number; blobW: number; blobH: number; seg: number; head: number; hands: number }
> = {
  n64: { sides: 12, blobW: 12, blobH: 9, seg: 2, head: 1, hands: 1 },
  toon: { sides: 16, blobW: 16, blobH: 12, seg: 3, head: 1.12, hands: 1.05 },
  glossy: { sides: 18, blobW: 18, blobH: 14, seg: 3, head: 1, hands: 1 },
  comic: { sides: 14, blobW: 14, blobH: 10, seg: 3, head: 1.38, hands: 1.3 },
};
/** Ink outline thickness, metres, for the outlined styles. */
const OUTLINE = { toon: 0.006, comic: 0.011 };

const hexc = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;

/**
 * The head's skin texture, wrapped round an egg-shaped sphere: the face (drawn on a
 * 64-unit grid) sits where the sphere faces -z, the rest is skin with hair at the top.
 */
const FACE_TEX = { w: 512, h: 256, x: 306, y: 62, size: 156 };
function faceDraw(l: Look) {
  return (g: Painter) => {
    const c = g.ctx;
    g.fill(l.skin);
    g.noise(0.02);
    // Hair over the crown and the back of the head.
    c.fillStyle = hexc(l.hair);
    c.fillRect(0, 0, g.w, FACE_TEX.y + 4);
    // The face (-z) is at u = 0.75, the back of the head at u = 0.25.
    c.fillRect(0, 0, FACE_TEX.x - 50, g.h * 0.6);
    c.save();
    c.translate(FACE_TEX.x, FACE_TEX.y);
    c.scale(FACE_TEX.size / 64, FACE_TEX.size / 64);
    const W = 64;
    const shade = (k: number, x: number, y: number, w: number, h: number) => {
      c.fillStyle =
        k < 1 ? `rgba(60,30,20,${(1 - k) * 0.6})` : `rgba(255,240,230,${(k - 1) * 0.6})`;
      c.fillRect(x, y, w, h);
    };
    // Cheek and jaw shading, blush.
    shade(0.93, 4, 47, W - 8, 17);
    if (l.lashes) {
      c.fillStyle = 'rgba(230,80,90,0.18)';
      for (const x of [14, 50]) {
        c.beginPath();
        c.ellipse(x, 40, 7, 4, 0, 0, Math.PI * 2);
        c.fill();
      }
    }
    if (l.jaw) {
      c.fillStyle = 'rgba(40,30,30,0.09)';
      c.fillRect(8, 46, 48, 16);
    }
    // Hairline.
    c.fillStyle = hexc(l.hair);
    c.fillRect(0, 0, W, 11);
    for (let x = 0; x < W; x += 3) c.fillRect(x, 11, 3, (x * 7) % 4);
    // Brows: arched and thin with lashes, straight and heavy without.
    c.strokeStyle = hexc(l.hair);
    c.lineCap = 'round';
    c.lineWidth = l.lashes ? 1.4 : 2.6;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(32 + s * 6, 22);
      c.quadraticCurveTo(32 + s * 13, l.lashes ? 16 : 19, 32 + s * 20, l.lashes ? 21 : 21);
      c.stroke();
    }
    // Eyes.
    for (const ex of [19, 45]) {
      if (l.shadow !== null) {
        c.fillStyle = hexc(l.shadow, 0.45);
        c.beginPath();
        c.ellipse(ex, 26, 8, 4.5, 0, Math.PI, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = '#f6f2ec';
      c.beginPath();
      c.ellipse(ex, 29, 6.5, l.lashes ? 3.6 : 3.1, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = hexc(l.eyes);
      c.beginPath();
      c.arc(ex, 29, 2.9, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#0c0c0c';
      c.beginPath();
      c.arc(ex, 29, 1.3, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#fff';
      c.fillRect(ex + 0.8, 27.2, 1.2, 1.2);
      // Upper lid line, and lashes flicked out.
      c.strokeStyle = l.lashes ? '#0c0c0c' : hexc(0x402820, 0.7);
      c.lineWidth = l.lashes ? 1.6 : 0.9;
      c.beginPath();
      c.ellipse(ex, 29, 7, 3.8, 0, Math.PI * 1.02, Math.PI * 1.98);
      c.stroke();
      if (l.lashes) {
        const out = ex < 32 ? -1 : 1;
        for (let i = 0; i < 3; i++) {
          c.beginPath();
          c.moveTo(ex + out * (3 + i * 1.6), 26 - (i === 2 ? 0 : 0.5));
          c.lineTo(ex + out * (5 + i * 2), 22.5 + i * 0.6);
          c.stroke();
        }
      }
    }
    // Nose: a shadow down one side and under the tip.
    shade(0.86, 33, 30, 2, 11);
    shade(0.82, 28.5, 42, 8, 1.6);
    // Mouth: full and glossy with lashes (lipstick), a simple line without.
    c.fillStyle = hexc(l.lips);
    c.beginPath();
    if (l.lashes) {
      c.moveTo(24, 50);
      c.quadraticCurveTo(28, 46.5, 32, 48);
      c.quadraticCurveTo(36, 46.5, 40, 50);
      c.quadraticCurveTo(32, 56.5, 24, 50);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.7)';
      c.fillRect(28, 52, 4, 1);
      c.strokeStyle = hexc(0x400010, 0.5);
      c.lineWidth = 0.6;
      c.beginPath();
      c.moveTo(25, 50);
      c.quadraticCurveTo(32, 51, 39, 50);
      c.stroke();
    } else {
      c.moveTo(25, 50);
      c.quadraticCurveTo(32, 48.5, 39, 50);
      c.quadraticCurveTo(32, 53, 25, 50);
      c.fill();
    }
    if (l.mustache) {
      c.fillStyle = hexc(l.hair);
      c.beginPath();
      c.moveTo(32, 45.5);
      c.quadraticCurveTo(22, 44, 18, 49);
      c.quadraticCurveTo(25, 47, 32, 48);
      c.quadraticCurveTo(39, 47, 46, 49);
      c.quadraticCurveTo(42, 44, 32, 45.5);
      c.fill();
    }
    if (l.mole) {
      c.fillStyle = '#2a1408';
      c.beginPath();
      c.arc(42, 44, 0.9, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  };
}

/** Cloth with a faint weave, or a glossy sheen stripe for latex and vinyl. */
function clothTexture(color: number, shiny: boolean): THREE.Texture {
  return customTexture(`cloth:${shiny ? 's' : 'w'}:${color}`, 32, 32, (g) => {
    g.fill(color);
    if (!shiny) {
      for (let y = 0; y < g.h; y += 2) g.fill(color, 0, y, g.w, 1, 1.12);
      g.noise(0.05);
    } else {
      for (let x = 0; x < g.w; x++) {
        const k =
          1 +
          1.2 * Math.max(0, 1 - Math.abs(x - 10) / 5) +
          0.5 * Math.max(0, 1 - Math.abs(x - 24) / 3);
        g.fill(color, x, 0, 1, g.h, k);
      }
      g.noise(0.02);
    }
  });
}

/** What a material is made of, for the lit styles. */
type Stuff = 'cloth' | 'skin' | 'shiny' | 'hair' | 'metal' | 'glass';

const toonRamps = new Map<number, THREE.Texture>();
function toonRamp(steps: number): THREE.Texture {
  let t = toonRamps.get(steps);
  if (!t) {
    const data = new Uint8Array(steps * 4);
    for (let i = 0; i < steps; i++) {
      const v = Math.round(110 + (145 * i) / (steps - 1));
      data.set([v, v, v, 255], i * 4);
    }
    const dt = new THREE.DataTexture(data, steps, 1, THREE.RGBAFormat);
    dt.minFilter = dt.magFilter = THREE.NearestFilter;
    dt.needsUpdate = true;
    t = dt;
    toonRamps.set(steps, t);
  }
  return t;
}

const inkMat = new THREE.MeshBasicMaterial({ color: 0x0a0a0e, side: THREE.BackSide });

/** Makes meshes in one art style. */
class Styler {
  readonly shape: (typeof STYLE_SHAPE)[ArtStyle];
  private mats = new Map<string, THREE.Material>();

  constructor(readonly style: ArtStyle) {
    this.shape = STYLE_SHAPE[style];
  }

  private material(skin: Skin, stuff: Stuff): THREE.Material {
    if (this.style === 'n64') return skinMaterial(skin);
    const key = `${typeof skin === 'object' ? skin.uuid : skin}:${stuff}`;
    let m = this.mats.get(key);
    if (m) return m;
    const map = typeof skin === 'number' ? null : typeof skin === 'string' ? texture(skin) : skin;
    const color = typeof skin === 'number' ? skin : 0xffffff;
    if (this.style === 'glossy') {
      const rough: Record<Stuff, number> = {
        cloth: 0.85,
        skin: 0.55,
        shiny: 0.18,
        hair: 0.45,
        metal: 0.25,
        glass: 0.05,
      };
      m = new THREE.MeshStandardMaterial({
        color,
        map,
        roughness: rough[stuff],
        metalness: stuff === 'metal' ? 0.8 : 0,
      });
    } else {
      m = new THREE.MeshToonMaterial({
        color,
        map,
        gradientMap: toonRamp(this.style === 'comic' ? 2 : 3),
      });
    }
    this.mats.set(key, m);
    return m;
  }

  /** A mesh in this style; outlined styles get an ink hull. */
  mesh(
    g: THREE.BufferGeometry,
    skin: Skin | Skin[],
    stuff: Stuff = 'cloth',
    ink = true,
  ): THREE.Mesh {
    if (this.style === 'n64') {
      const n = g.getAttribute('normal');
      const c = new Float32Array(n.count * 3);
      for (let i = 0; i < n.count; i++) {
        const [r, gg, b] = propLight(0, 0, 0, n.getX(i), n.getY(i), n.getZ(i));
        c.set([r, gg, b], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    const mat = Array.isArray(skin)
      ? skin.map((s) => this.material(s, stuff))
      : this.material(skin, stuff);
    const m = new THREE.Mesh(g, mat);
    if (ink && (this.style === 'toon' || this.style === 'comic')) {
      const hull = g.clone();
      hull.clearGroups();
      const p = hull.getAttribute('position');
      const n = hull.getAttribute('normal');
      const t = OUTLINE[this.style];
      for (let i = 0; i < p.count; i++)
        p.setXYZ(
          i,
          p.getX(i) + n.getX(i) * t,
          p.getY(i) + n.getY(i) * t,
          p.getZ(i) + n.getZ(i) * t,
        );
      m.add(new THREE.Mesh(hull, inkMat));
    }
    return m;
  }

  limb(r0: number, r1: number, len: number, skin: Skin, stuff: Stuff = 'cloth', depth = 1) {
    return this.mesh(limb(r0, r1, len, this.shape.sides, depth), skin, stuff);
  }
  blob(rx: number, ry: number, rz: number, skin: Skin, stuff: Stuff = 'cloth', ink = true) {
    return this.mesh(blob(rx, ry, rz, this.shape.blobW, this.shape.blobH), skin, stuff, ink);
  }
  box(w: number, h: number, d: number, r: number, skin: Skin | Skin[], stuff: Stuff = 'cloth') {
    return this.mesh(
      roundedBox(w, h, d, Math.min(r, w / 2, h / 2, d / 2) * 0.99, this.shape.seg),
      skin,
      stuff,
    );
  }
  /** A flared skirt or coat tail hanging from the origin. */
  skirt(
    r0: number,
    r1: number,
    len: number,
    skin: Skin,
    stuff: Stuff = 'cloth',
    depth = 0.8,
    /** Gap left open at the front, radians (for hair framing a face). */
    gap = 0,
  ) {
    const g = new THREE.CylinderGeometry(
      r0,
      r1,
      len,
      this.shape.sides * 2,
      2,
      true,
      Math.PI + gap / 2,
      Math.PI * 2 - gap,
    );
    g.translate(0, -len / 2, 0);
    g.scale(1, 1, depth);
    g.computeVertexNormals();
    const m = this.mesh(g, skin, stuff);
    const mat = m.material as THREE.Material;
    mat.side = THREE.DoubleSide;
    return m;
  }
}

function put<T extends THREE.Object3D>(
  o: T,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): T {
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
}

/** An egg-shaped head, narrower at the jaw, about 18 x 23 x 20 cm. */
function headGeometry(w: number, h: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, w, h);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const jaw = y < 0 ? -y : 0;
    p.setXYZ(i, p.getX(i) * (1 - 0.25 * jaw) * 0.088, y * 0.116, p.getZ(i) * (1 - 0.1 * jaw) * 0.1);
  }
  g.computeVertexNormals();
  return g;
}

/** Joint pivots of a rig, in the order the walk cycle drives them. */
interface Joints {
  body: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  shoulderL: THREE.Group;
  shoulderR: THREE.Group;
  elbowL: THREE.Group;
  elbowR: THREE.Group;
  hipL: THREE.Group;
  hipR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  handR: THREE.Group;
}

function joint(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/** What covers each part of the body, per outfit. */
interface Zones {
  chest: Skin;
  belly: Skin;
  pelvis: Skin;
  upperArm: Skin;
  forearm: Skin;
  thigh: Skin;
  shin: Skin;
  stuff: Stuff;
}

function zones(l: Look): Zones {
  const weave = clothTexture(l.cloth, false);
  const sheen = clothTexture(l.cloth, true);
  switch (l.outfit) {
    case 'tux':
      return {
        chest: weave,
        belly: weave,
        pelvis: l.cloth,
        upperArm: weave,
        forearm: weave,
        thigh: l.cloth,
        shin: l.cloth,
        stuff: 'cloth',
      };
    case 'catsuit':
      return {
        chest: sheen,
        belly: sheen,
        pelvis: sheen,
        upperArm: sheen,
        forearm: sheen,
        thigh: sheen,
        shin: sheen,
        stuff: 'shiny',
      };
    case 'disco':
      // Tie-front halter, bare midriff and arms, satin hot pants, bare legs.
      return {
        chest: clothTexture(l.trim, true),
        belly: l.skin,
        pelvis: sheen,
        upperArm: l.skin,
        forearm: l.skin,
        thigh: l.skin,
        shin: l.skin,
        stuff: 'shiny',
      };
    case 'fembot':
      // Vinyl mini dress, bare arms and legs.
      return {
        chest: sheen,
        belly: sheen,
        pelvis: sheen,
        upperArm: l.skin,
        forearm: l.skin,
        thigh: l.skin,
        shin: l.skin,
        stuff: 'shiny',
      };
    case 'trench':
    case 'mac':
      return {
        chest: weave,
        belly: weave,
        pelvis: weave,
        upperArm: weave,
        forearm: weave,
        thigh: 0x2a2a30,
        shin: 0x2a2a30,
        stuff: 'cloth',
      };
  }
}

/** Guns are held out in front; melee weapons and fists hang at the side. */
const TWO_HANDED: readonly string[] = ['shotgun', 'rpg', 'flamethrower', 'smg'];

export class AvatarRig {
  readonly root = new THREE.Group();
  private j: Joints;
  private phase = 0;
  private speed = 0;
  private last = new THREE.Vector3();
  private hasLast = false;
  private fallen = 0;
  private weapon: WeaponKind | null = null;
  private time = Math.random() * 10;

  constructor(avatar: AvatarId | string, style: ArtStyle = GAME_ART_STYLE) {
    const l = LOOKS[avatar] ?? LOOKS.walther!;
    const S = new Styler(style);
    const sh = S.shape;
    const z = zones(l);
    const H = TUNING.player.height;
    const body = joint(this.root, 0, 0, 0);
    const legLen = H * 0.5;
    const pelvis = joint(body, 0, legLen, 0);
    const torso = joint(pelvis, 0, 0.08, 0);
    const torsoH = H * 0.3;
    const head = joint(torso, 0, torsoH + 0.04, 0);
    head.scale.setScalar(sh.head);
    const sw = 0.18 * l.shoulders;
    const shoulderL = joint(torso, -sw - 0.04, torsoH - 0.05, 0);
    const shoulderR = joint(torso, sw + 0.04, torsoH - 0.05, 0);
    const upperArm = 0.28;
    const elbowL = joint(shoulderL, 0, -upperArm, 0);
    const elbowR = joint(shoulderR, 0, -upperArm, 0);
    const hw = 0.085 * l.hips;
    const hipL = joint(pelvis, -hw, -0.02, 0);
    const hipR = joint(pelvis, hw, -0.02, 0);
    const thigh = legLen * 0.48;
    const kneeL = joint(hipL, 0, -thigh, 0);
    const kneeR = joint(hipR, 0, -thigh, 0);
    const handR = joint(elbowR, 0, -0.27, 0);
    this.j = {
      body,
      pelvis,
      torso,
      head,
      shoulderL,
      shoulderR,
      elbowL,
      elbowR,
      hipL,
      hipR,
      kneeL,
      kneeR,
      handR,
    };
    const stuff = z.stuff;
    const coat = l.outfit === 'trench' || l.outfit === 'mac';

    // Hips: rounded, wide on curvy figures; a curve to the seat behind.
    const curvy = l.bust > 0;
    pelvis.add(
      curvy
        ? put(S.blob(0.135 * l.hips, 0.12, 0.115, z.pelvis, stuff), 0, -0.01, 0.01)
        : put(S.box(0.3 * l.hips, 0.2, 0.2, 0.09, z.pelvis, stuff), 0, 0, 0.01),
    );
    if (l.outfit === 'tux')
      pelvis.add(put(S.box(0.34 * l.hips, 0.22, 0.22, 0.05, z.chest), 0, 0.04, 0.01));
    if (l.outfit === 'disco') {
      // Hot pants: a wide belt with a big buckle.
      pelvis.add(
        put(S.limb(0.155 * l.hips, 0.155 * l.hips, 0.04, l.trim, 'shiny', 0.68), 0, 0.1, 0),
      );
      pelvis.add(put(S.box(0.05, 0.04, 0.012, 0.008, 0xf0d040, 'metal'), 0, 0.08, -0.105));
    }
    if (l.outfit === 'fembot')
      pelvis.add(
        put(S.skirt(0.16 * l.hips, 0.2 * l.hips, 0.2, z.pelvis, 'shiny', 0.75), 0, 0.06, 0),
      );
    if (coat) pelvis.add(put(S.skirt(0.17, 0.24, 0.55, z.chest, 'cloth', 0.75), 0, 0.08, 0));

    // Torso: tapered waist up to a rounded chest.
    const waist = 0.12 * l.waist;
    torso.add(
      put(
        S.limb(
          waist * 1.15,
          0.13 * l.hips,
          torsoH * 0.5,
          z.belly,
          z.belly === l.skin ? 'skin' : stuff,
          0.75,
        ),
        0,
        torsoH * 0.5,
        0,
      ),
    );
    torso.add(
      put(
        S.box(
          (curvy ? 0.27 : 0.34) * l.shoulders,
          torsoH * 0.55,
          0.2,
          l.bust > 0 ? 0.095 : 0.08,
          z.chest,
          stuff,
        ),
        0,
        torsoH * 0.72,
        0,
      ),
    );
    if (l.bust > 0) {
      for (const s of [-1, 1])
        torso.add(
          put(
            S.blob(0.058 * l.bust, 0.052 * l.bust, 0.05 * l.bust, z.chest, stuff),
            s * 0.058,
            torsoH * 0.64,
            -0.07,
            0,
            s * 0.25,
          ),
        );
    }
    switch (l.outfit) {
      case 'tux': {
        torso.add(
          put(S.box(0.1, torsoH * 0.62, 0.02, 0.008, l.shirt ?? 0xffffff), 0, torsoH * 0.64, -0.1),
        );
        for (const s of [-1, 1])
          torso.add(
            put(
              S.box(0.045, torsoH * 0.5, 0.015, 0.006, l.trim, 'shiny'),
              s * 0.055,
              torsoH * 0.7,
              -0.108,
              0,
              0,
              s * 0.3,
            ),
          );
        for (const s of [-1, 1])
          torso.add(
            put(S.blob(0.03, 0.018, 0.012, 0x050505, 'shiny'), s * 0.028, torsoH - 0.02, -0.112),
          );
        torso.add(put(S.blob(0.012, 0.012, 0.012, 0x050505), 0, torsoH - 0.02, -0.115));
        torso.add(
          put(S.box(0.04, 0.02, 0.01, 0.004, 0xf4f4f0), 0.11 * l.shoulders, torsoH * 0.78, -0.105),
        );
        for (const y of [0.35, 0.5])
          torso.add(put(S.blob(0.008, 0.008, 0.006, 0x050505), 0, torsoH * y, -0.098));
        break;
      }
      case 'catsuit':
        torso.add(
          put(S.box(0.008, torsoH * 0.85, 0.01, 0.003, 0xb0b0b8, 'metal'), 0, torsoH * 0.5, -0.1),
        );
        torso.add(put(S.limb(waist * 1.2, waist * 1.2, 0.035, 0x111114, 'shiny', 0.8), 0, 0.06, 0));
        torso.add(put(S.box(0.045, 0.035, 0.012, 0.006, l.trim, 'metal'), 0, 0.045, -waist));
        break;
      case 'disco':
        // Halter knot under the bust, a choker, gold hoops.
        torso.add(put(S.blob(0.03, 0.022, 0.02, l.trim, 'shiny'), 0, torsoH * 0.5, -0.1));
        for (const s of [-1, 1])
          torso.add(
            put(
              S.blob(0.014, 0.04, 0.01, l.trim, 'shiny'),
              s * 0.02,
              torsoH * 0.45,
              -0.1,
              0,
              0,
              s * 0.5,
            ),
          );
        torso.add(put(S.limb(0.052, 0.052, 0.015, l.trim, 'shiny'), 0, torsoH + 0.06, 0));
        break;
      case 'fembot':
        // White collar and a ruffle down the front.
        torso.add(put(S.limb(0.06, 0.07, 0.03, l.trim), 0, torsoH + 0.02, 0));
        for (let i = 0; i < 4; i++)
          torso.add(put(S.blob(0.03, 0.012, 0.012, l.trim), 0, torsoH * (0.42 + i * 0.1), -0.105));
        break;
      case 'trench':
      case 'mac': {
        // Shirt and tie in the collar, wide lapels, a belt with a buckle.
        torso.add(
          put(S.box(0.08, torsoH * 0.3, 0.02, 0.008, l.shirt ?? 0xffffff), 0, torsoH * 0.85, -0.1),
        );
        torso.add(
          put(
            S.box(0.025, torsoH * 0.28, 0.012, 0.005, l.outfit === 'mac' ? 0x802020 : 0x111111),
            0,
            torsoH * 0.8,
            -0.112,
          ),
        );
        for (const s of [-1, 1])
          torso.add(
            put(
              S.box(0.07, torsoH * 0.42, 0.02, 0.01, z.chest),
              s * 0.07,
              torsoH * 0.78,
              -0.105,
              0,
              0,
              s * 0.35,
            ),
          );
        torso.add(put(S.limb(waist * 1.25, waist * 1.25, 0.04, l.trim, 'cloth', 0.8), 0, 0.08, 0));
        torso.add(
          put(S.box(0.045, 0.035, 0.012, 0.006, 0xc0a040, 'metal'), 0, 0.06, -waist * 1.05),
        );
        // Collar turned up.
        torso.add(put(S.limb(0.075, 0.06, 0.07, z.chest, 'cloth'), 0, torsoH + 0.08, 0));
        break;
      }
    }
    torso.add(put(S.limb(0.045, 0.05, 0.09, l.skin, 'skin'), 0, torsoH + 0.07, 0));
    if (l.outfit === 'tux')
      torso.add(put(S.limb(0.05, 0.055, 0.04, l.shirt ?? 0xffffff), 0, torsoH + 0.02, 0));

    // Head: an egg with the face painted on the front, plus nose, ears, hair.
    const face = customTexture(`face:${avatar}`, FACE_TEX.w, FACE_TEX.h, faceDraw(l));
    head.add(put(S.mesh(headGeometry(sh.blobW * 2, sh.blobH * 2), face, 'skin'), 0, 0.13, 0));
    head.add(
      put(
        S.blob(0.014 * l.nose, 0.024 * l.nose, 0.018 * l.nose, l.skin, 'skin', l.nose > 2),
        0,
        0.1,
        -0.1 - 0.008 * l.nose,
        -0.25,
      ),
    );
    for (const s of [-1, 1])
      head.add(put(S.blob(0.012, 0.025, 0.018, l.skin, 'skin'), s * 0.085, 0.12, 0.01));
    switch (l.hairStyle) {
      case 'slick':
        head.add(put(S.blob(0.092, 0.055, 0.104, l.hair, 'hair'), 0, 0.215, 0.012));
        head.add(put(S.blob(0.03, 0.025, 0.05, l.hair, 'hair'), -0.04, 0.24, -0.05, 0, 0, 0.4));
        break;
      case 'short':
        head.add(put(S.blob(0.09, 0.05, 0.1, l.hair, 'hair'), 0, 0.21, 0.015));
        break;
      case 'ponytail': {
        head.add(put(S.blob(0.1, 0.07, 0.11, l.hair, 'hair'), 0, 0.21, 0.012));
        head.add(put(S.blob(0.07, 0.035, 0.03, l.hair, 'hair'), -0.03, 0.22, -0.085, 0, 0, 0.35));
        head.add(put(S.box(0.17, 0.2, 0.05, 0.02, l.hair, 'hair'), 0, 0.1, 0.085));
        const tail = put(new THREE.Group(), 0, 0.22, 0.1, -0.5);
        tail.add(S.limb(0.04, 0.012, 0.36, l.hair, 'hair'));
        tail.add(put(S.limb(0.03, 0.03, 0.025, l.trim, 'metal'), 0, 0.01, 0));
        head.add(tail);
        // Cat ears on the mask.
        for (const s of [-1, 1])
          head.add(
            put(
              S.limb(0.03, 0.002, 0.06, 0x111114, 'shiny'),
              s * 0.055,
              0.225,
              0,
              0,
              0,
              s * 0.2,
            ).rotateZ(Math.PI),
          );
        break;
      }
      case 'afroPuffs':
        head.add(put(S.blob(0.095, 0.06, 0.105, l.hair, 'hair'), 0, 0.215, 0.012));
        for (const s of [-1, 1])
          head.add(put(S.blob(0.1, 0.1, 0.1, l.hair, 'hair'), s * 0.1, 0.28, 0.02));
        for (const s of [-1, 1])
          head.add(put(S.limb(0.014, 0.014, 0.05, 0xf0c040, 'metal'), s * 0.09, 0.09, -0.005));
        break;
      case 'flip': {
        // Big blonde 60s bob flipped out at the ends, with a headband.
        head.add(put(S.blob(0.11, 0.085, 0.12, l.hair, 'hair'), 0, 0.2, 0.01));
        head.add(put(S.skirt(0.1, 0.125, 0.16, l.hair, 'hair', 1, 1.7), 0, 0.2, 0.012));
        head.add(put(S.skirt(0.125, 0.155, 0.03, l.hair, 'hair', 1, 1.9), 0, 0.045, 0.012));
        head.add(put(S.limb(0.105, 0.105, 0.02, l.trim), 0, 0.24, 0.005));
        break;
      }
    }
    if (l.hat) {
      head.add(put(S.limb(0.16, 0.16, 0.015, l.hat.color), 0, 0.235, 0.01));
      head.add(put(S.limb(0.085, 0.1, 0.11, l.hat.color), 0, 0.34, 0.01));
      head.add(put(S.limb(0.101, 0.101, 0.025, l.hat.band), 0, 0.26, 0.01));
    }
    if (l.glasses === 'shades') {
      for (const s of [-1, 1])
        head.add(put(S.box(0.06, 0.035, 0.012, 0.01, 0x050508, 'glass'), s * 0.04, 0.138, -0.104));
      head.add(put(S.box(0.03, 0.008, 0.008, 0.003, 0x050508, 'metal'), 0, 0.145, -0.108));
    }

    // Arms.
    for (const [shoulder, elbow] of [
      [shoulderL, elbowL],
      [shoulderR, elbowR],
    ] as const) {
      const ua = z.upperArm;
      const fa = z.forearm;
      const uaStuff: Stuff = ua === l.skin ? 'skin' : stuff;
      const faStuff: Stuff = fa === l.skin ? 'skin' : stuff;
      const a = curvy ? 0.82 : 1;
      shoulder.add(S.blob(0.05 * a, 0.045 * a, 0.05 * a, ua, uaStuff));
      shoulder.add(S.limb(0.05 * a, 0.042 * a, upperArm, ua, uaStuff));
      elbow.add(S.limb(0.043 * a, 0.033 * a, 0.24, fa, faStuff));
      if (l.outfit === 'tux')
        elbow.add(put(S.limb(0.037, 0.037, 0.03, l.shirt ?? 0xffffff), 0, -0.235, 0));
      if (l.outfit === 'fembot')
        elbow.add(put(S.limb(0.04, 0.04, 0.02, l.trim, 'shiny'), 0, -0.22, 0));
      if (l.outfit === 'disco')
        elbow.add(put(S.limb(0.04, 0.04, 0.02, 0xf0c040, 'metal'), 0, -0.2, 0));
      // Hand: palm, thumb and a row of fingers.
      const hand = put(new THREE.Group(), 0, -0.27, 0);
      hand.scale.setScalar(sh.hands);
      const glove = l.outfit === 'catsuit' ? 0x111114 : l.skin;
      const gStuff: Stuff = glove === l.skin ? 'skin' : 'shiny';
      hand.add(put(S.box(0.055, 0.06, 0.032, 0.014, glove, gStuff), 0, -0.01, 0));
      hand.add(
        put(S.box(0.018, 0.04, 0.018, 0.008, glove, gStuff), -0.032, -0.005, -0.012, 0, 0, 0.4),
      );
      for (let i = 0; i < 4; i++)
        hand.add(
          put(
            S.box(0.012, 0.04, 0.016, 0.006, glove, gStuff),
            -0.019 + i * 0.0127,
            -0.055,
            -0.002,
            0.25,
          ),
        );
      elbow.add(hand);
    }

    // Legs: shapely thighs, then shoes or boots.
    for (const [hip, knee] of [
      [hipL, kneeL],
      [hipR, kneeR],
    ] as const) {
      const thighTop = 0.074 * Math.max(1, l.hips * 0.85);
      const tStuff: Stuff = z.thigh === l.skin ? 'skin' : stuff;
      hip.add(S.limb(thighTop, 0.054, thigh + 0.02, z.thigh, tStuff));
      const shin = thigh - 0.05;
      const sStuff: Stuff = z.shin === l.skin ? 'skin' : stuff;
      switch (l.footwear) {
        case 'kneeBoots':
        case 'gogo': {
          const shiny: Stuff = 'shiny';
          knee.add(put(S.limb(0.058, 0.044, 0.04, l.shoes, shiny), 0, 0.02, 0));
          knee.add(S.limb(0.055, 0.042, shin, l.shoes, shiny));
          if (l.footwear === 'gogo')
            knee.add(put(S.box(0.08, 0.05, 0.17, 0.025, l.shoes, shiny), 0, -shin - 0.025, -0.035));
          else {
            knee.add(
              put(S.box(0.072, 0.05, 0.18, 0.025, l.shoes, shiny), 0, -shin - 0.015, -0.045, -0.2),
            );
            knee.add(put(S.limb(0.012, 0.008, 0.07, l.shoes, shiny), 0, -shin - 0.02, 0.035));
          }
          break;
        }
        case 'platforms':
          knee.add(S.limb(0.052, 0.04, shin, z.shin, sStuff));
          knee.add(put(S.limb(0.045, 0.045, 0.1, l.shoes, 'shiny'), 0, -shin + 0.06, 0));
          knee.add(put(S.box(0.085, 0.09, 0.2, 0.025, l.shoes, 'shiny'), 0, -shin - 0.03, -0.04));
          break;
        case 'longShoes':
          knee.add(S.limb(0.052, 0.042, shin, z.shin, sStuff));
          knee.add(
            put(S.box(0.09, 0.07, 0.34, 0.035, l.shoes, 'shiny'), 0, -shin - 0.03, -0.09, 0.08),
          );
          break;
        default:
          knee.add(S.limb(0.052, 0.042, shin, z.shin, sStuff));
          knee.add(put(S.box(0.09, 0.07, 0.24, 0.03, l.shoes, 'shiny'), 0, -shin - 0.03, -0.04));
      }
    }
  }

  /** Puts the weapon model in the right hand. */
  private setWeapon(kind: WeaponKind): void {
    if (kind === this.weapon) return;
    this.weapon = kind;
    this.j.handR.clear();
    if (kind === 'fists') return;
    const m = itemModel(kind as ItemKind);
    // Item models lie along +x with their top up; in the hand the barrel runs down the forearm.
    m.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, -1, 0),
        new THREE.Vector3(0, 0, -1),
        new THREE.Vector3(1, 0, 0),
      ),
    );
    m.position.set(0, -0.02, 0.03);
    this.j.handR.add(m);
  }

  /** Advances the animation. `pos` is where the spy stands this frame. */
  update(dt: number, pos: THREE.Vector3, yaw: number, dead: boolean, weapon: WeaponKind): void {
    const A = AVATAR_ANIM;
    this.time += dt;
    if (this.hasLast && dt > 0) {
      const moved = Math.hypot(pos.x - this.last.x, pos.z - this.last.z);
      // Teleports (respawn) are not walking.
      const v = moved > 2 ? 0 : moved / dt;
      this.speed += (v - this.speed) * Math.min(1, dt * A.speedSmoothing);
      this.phase += moved > 2 ? 0 : moved * A.stride;
    }
    this.last.copy(pos);
    this.hasLast = true;
    this.root.position.copy(pos);
    this.root.rotation.y = yaw;
    this.setWeapon(weapon);

    const j = this.j;
    this.fallen = dead ? Math.min(1, this.fallen + dt / A.fall) : 0;
    // Falls backwards, ending flat on the floor.
    const f = this.fallen * this.fallen;
    j.body.rotation.x = f * (Math.PI / 2);
    j.body.position.y = f * 0.12;

    const amt = dead ? 0 : Math.min(1, this.speed / TUNING.player.walkSpeed);
    const s = Math.sin(this.phase);
    const swing = s * A.legSwing * amt;
    j.hipL.rotation.x = swing;
    j.hipR.rotation.x = -swing;
    j.kneeL.rotation.x = -Math.max(0, -s) * A.kneeBend * amt;
    j.kneeR.rotation.x = -Math.max(0, s) * A.kneeBend * amt;
    j.pelvis.position.y = TUNING.player.height * 0.5 + Math.abs(Math.cos(this.phase)) * A.bob * amt;
    const breathe = Math.sin(this.time * 2.2) * 0.02;
    j.torso.rotation.x = breathe * 0.5 - 0.05 * amt;
    j.head.rotation.x = -breathe * 0.3;

    const gun = weapon !== 'fists' && weapon !== 'pipe';
    const armSwing = s * A.armSwing * amt;
    if (gun && !dead) {
      // Arm straight out, aiming where they face.
      j.shoulderR.rotation.set(Math.PI / 2 - 0.05, 0, 0.08);
      j.elbowR.rotation.set(0, 0, 0);
      if (TWO_HANDED.includes(weapon)) {
        j.shoulderL.rotation.set(Math.PI / 2 - 0.2, 0, -0.55);
        j.elbowL.rotation.set(0.3, 0, 0);
      } else {
        j.shoulderL.rotation.set(-armSwing, 0, -0.06);
        j.elbowL.rotation.set(0.2, 0, 0);
      }
    } else {
      j.shoulderR.rotation.set(armSwing, 0, 0.06);
      j.shoulderL.rotation.set(-armSwing, 0, -0.06);
      j.elbowR.rotation.set(0.25 + Math.max(0, armSwing), 0, 0);
      j.elbowL.rotation.set(0.25 + Math.max(0, -armSwing), 0, 0);
      if (dead) {
        j.shoulderR.rotation.set(-2.6 * f, 0, 0.3);
        j.shoulderL.rotation.set(-2.6 * f, 0, -0.3);
      }
    }
  }

  /** A posed, standing still frame for character sheets. */
  pose(kind: 'stand' | 'aim'): void {
    const j = this.j;
    if (kind === 'stand') {
      j.shoulderL.rotation.set(0.05, 0, -0.14);
      j.shoulderR.rotation.set(0.05, 0, 0.14);
      j.elbowL.rotation.set(0.3, 0, 0);
      j.elbowR.rotation.set(0.3, 0, 0);
      j.hipL.rotation.set(0, 0, -0.03);
      j.hipR.rotation.set(0.12, 0, 0.05);
      j.kneeR.rotation.set(-0.2, 0, 0);
    } else {
      j.shoulderR.rotation.set(Math.PI / 2 - 0.05, 0, 0.08);
      j.shoulderL.rotation.set(Math.PI / 2 - 0.2, 0, -0.55);
      j.elbowL.rotation.set(0.3, 0, 0);
    }
  }
}
