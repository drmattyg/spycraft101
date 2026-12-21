import * as THREE from 'three';

/**
 * Small procedural textures drawn once at startup, in the spirit of N64 games: 32-64 px,
 * a little per-pixel noise, and bilinear filtering (the N64 smoothed its textures; it was the
 * PlayStation that showed hard pixels). Everything is drawn in code, so there are no asset
 * files or licences to track.
 */

export type Draw = (g: Painter) => void;

/** Deterministic noise so textures look the same on every load. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rgb(hex: number, k = 1): string {
  const r = Math.max(0, Math.min(255, Math.round(((hex >> 16) & 255) * k)));
  const g = Math.max(0, Math.min(255, Math.round(((hex >> 8) & 255) * k)));
  const b = Math.max(0, Math.min(255, Math.round((hex & 255) * k)));
  return `rgb(${r},${g},${b})`;
}

export class Painter {
  readonly rand: () => number;
  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly w: number,
    readonly h: number,
    seed: number,
  ) {
    this.rand = mulberry32(seed);
  }
  fill(color: number, x = 0, y = 0, w = this.w, h = this.h, k = 1): void {
    this.ctx.fillStyle = rgb(color, k);
    this.ctx.fillRect(x, y, w, h);
  }
  /** Multiplies every pixel by a random factor in [1 - amount, 1 + amount]. */
  noise(amount: number): void {
    const img = this.ctx.getImageData(0, 0, this.w, this.h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const k = 1 + (this.rand() * 2 - 1) * amount;
      d[i] = d[i]! * k;
      d[i + 1] = d[i + 1]! * k;
      d[i + 2] = d[i + 2]! * k;
    }
    this.ctx.putImageData(img, 0, 0);
  }
  /** A raised or sunken rectangle: light on one side, dark on the other. */
  bevel(x: number, y: number, w: number, h: number, base: number, raised = true, edge = 1): void {
    const hi = raised ? 1.25 : 0.7;
    const lo = raised ? 0.7 : 1.25;
    this.fill(base, x, y, w, edge, hi);
    this.fill(base, x, y, edge, h, hi);
    this.fill(base, x, y + h - edge, w, edge, lo);
    this.fill(base, x + w - edge, y, edge, h, lo);
  }
}

function canvasTexture(w: number, h: number, seed: number, draw: Draw): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  draw(new Painter(ctx, w, h, seed));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

// ---------------------------------------------------------------- patterns

function wallpaper(base: number, ink: number, style: number): Draw {
  return (g) => {
    g.fill(base);
    if (style === 0) {
      // Pinstripes with a thin double line.
      for (let x = 0; x < g.w; x += 16) {
        g.fill(ink, x, 0, 2, g.h);
        g.fill(ink, x + 5, 0, 1, g.h, 0.9);
      }
    } else if (style === 1) {
      // Diamond lattice with a dot in each cell.
      g.ctx.strokeStyle = rgb(ink);
      g.ctx.lineWidth = 1.5;
      for (let i = -g.w; i < g.w * 2; i += 16) {
        g.ctx.beginPath();
        g.ctx.moveTo(i, 0);
        g.ctx.lineTo(i + g.h, g.h);
        g.ctx.moveTo(i, g.h);
        g.ctx.lineTo(i + g.h, 0);
        g.ctx.stroke();
      }
      for (let y = 8; y < g.h; y += 16)
        for (let x = 0; x < g.w; x += 16) g.fill(ink, x - 1, y - 1, 3, 3);
    } else {
      // Small damask-ish motif in offset rows.
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
          const cx = col * 16 + (row % 2) * 8 + 8;
          const cy = row * 16 + 8;
          g.fill(ink, cx - 1, cy - 5, 2, 10);
          g.fill(ink, cx - 4, cy - 1, 8, 2);
          g.fill(ink, cx - 3, cy - 3, 2, 2, 1.1);
          g.fill(ink, cx + 1, cy - 3, 2, 2, 1.1);
          g.fill(ink, cx - 3, cy + 1, 2, 2, 1.1);
          g.fill(ink, cx + 1, cy + 1, 2, 2, 1.1);
        }
      }
    }
    g.noise(0.06);
  };
}

const planks: Draw = (g) => {
  const base = 0x7a5232;
  const rows = 4;
  const ph = g.h / rows;
  for (let r = 0; r < rows; r++) {
    const k = 0.85 + g.rand() * 0.3;
    g.fill(base, 0, r * ph, g.w, ph, k);
    // Grain.
    for (let i = 0; i < 5; i++) {
      const y = r * ph + 1 + Math.floor(g.rand() * (ph - 2));
      g.fill(base, 0, y, g.w, 1, k * 0.82);
    }
    g.fill(base, 0, r * ph, g.w, 1, 0.45);
    const seam = Math.floor(g.rand() * g.w);
    g.fill(base, seam, r * ph, 1, ph, 0.45);
  }
  g.noise(0.08);
};

const checker: Draw = (g) => {
  const n = 4;
  const s = g.w / n;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) g.fill((x + y) % 2 ? 0x2a2a30 : 0xd8d2c0, x * s, y * s, s, s);
  for (let i = 0; i <= n; i++) {
    g.fill(0x777068, i * s - 0.5, 0, 1, g.h);
    g.fill(0x777068, 0, i * s - 0.5, g.w, 1);
  }
  g.noise(0.05);
};

const carpet: Draw = (g) => {
  g.fill(0x6e2430);
  // Border-less repeating diamond, very low contrast.
  for (let y = 0; y < g.h; y += 8)
    for (let x = (y / 8) % 2 ? 4 : 0; x < g.w; x += 8) g.fill(0x6e2430, x + 3, y + 3, 2, 2, 1.25);
  g.noise(0.18);
};

const ceilingTiles: Draw = (g) => {
  g.fill(0xcfcabd);
  g.noise(0.07);
  // Speckles.
  for (let i = 0; i < 90; i++)
    g.fill(0x8a857a, Math.floor(g.rand() * g.w), Math.floor(g.rand() * g.h), 1, 1);
  const s = g.w / 2;
  for (let i = 0; i < 2; i++) {
    g.fill(0x8f8a7e, i * s, 0, 1, g.h);
    g.fill(0x8f8a7e, 0, i * s, g.w, 1);
  }
};

const doorPanels: Draw = (g) => {
  const base = 0x6b4423;
  g.fill(base);
  for (let i = 0; i < 6; i++) g.fill(base, 0, Math.floor(g.rand() * g.h), g.w, 1, 0.85);
  // Four recessed panels.
  const px = 8;
  const pw = (g.w - px * 3) / 2;
  const ph = [40, 56];
  let y = 10;
  for (const h of ph) {
    for (const x of [px, px * 2 + pw]) {
      g.fill(base, x, y, pw, h, 0.92);
      g.bevel(x, y, pw, h, base, false, 2);
    }
    y += h + 10;
  }
  g.noise(0.07);
};

const concrete: Draw = (g) => {
  g.fill(0x6a6a6e);
  g.noise(0.16);
  for (let i = 0; i < 6; i++) {
    const x = Math.floor(g.rand() * g.w);
    const y = Math.floor(g.rand() * g.h);
    g.fill(0x6a6a6e, x, y, 3 + Math.floor(g.rand() * 5), 2, 0.75);
  }
};

const brick: Draw = (g) => {
  g.fill(0x8c8478);
  const bh = 8;
  const bw = 16;
  for (let row = 0; row < g.h / bh; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let x = -bw; x < g.w; x += bw) {
      g.fill(0x8a3b2a, x + off + 1, row * bh + 1, bw - 1, bh - 1, 0.85 + g.rand() * 0.3);
    }
  }
  g.noise(0.1);
};

const metal: Draw = (g) => {
  g.fill(0x9ea2aa);
  for (let y = 0; y < g.h; y++) g.fill(0x9ea2aa, 0, y, g.w, 1, 0.9 + g.rand() * 0.2);
  g.noise(0.04);
};

const trim: Draw = (g) => {
  g.fill(0x4a2e1a);
  for (let i = 0; i < 6; i++) g.fill(0x4a2e1a, 0, Math.floor(g.rand() * g.h), g.w, 1, 1.25);
  g.noise(0.08);
};

const lamp: Draw = (g) => {
  g.fill(0xfff6d8);
  g.bevel(0, 0, g.w, g.h, 0xd0c8b0, true, 2);
  for (let x = 6; x < g.w - 4; x += 6) g.fill(0xe8dcb8, x, 3, 1, g.h - 6);
};

const furnitureWood: Draw = (g) => {
  const base = 0x8b5a2b;
  g.fill(base);
  for (let i = 0; i < 14; i++) {
    const y = Math.floor(g.rand() * g.h);
    g.fill(base, 0, y, g.w, 1, 0.78 + g.rand() * 0.1);
  }
  // A knot.
  g.fill(base, 20, 40, 5, 3, 0.65);
  g.noise(0.06);
};

const rug: Draw = (g) => {
  const red = 0x7a1f2b;
  const navy = 0x1f2a4a;
  const cream = 0xd8c8a0;
  g.fill(red);
  g.fill(navy, 3, 3, g.w - 6, g.h - 6);
  g.fill(red, 6, 6, g.w - 12, g.h - 12);
  // Border dots.
  for (let x = 6; x < g.w - 6; x += 4) {
    g.fill(cream, x, 4, 2, 1);
    g.fill(cream, x, g.h - 5, 2, 1);
  }
  // Central medallion: concentric diamonds.
  const cx = g.w / 2;
  const cy = g.h / 2;
  const colors = [navy, cream, red, navy, cream];
  for (let i = 0; i < colors.length; i++) {
    const r = 16 - i * 3;
    g.ctx.fillStyle = `#${colors[i]!.toString(16).padStart(6, '0')}`;
    g.ctx.beginPath();
    g.ctx.moveTo(cx - r * 1.4, cy);
    g.ctx.lineTo(cx, cy - r);
    g.ctx.lineTo(cx + r * 1.4, cy);
    g.ctx.lineTo(cx, cy + r);
    g.ctx.fill();
  }
  // Corner motifs.
  for (const [x, y] of [
    [10, 10],
    [g.w - 14, 10],
    [10, g.h - 14],
    [g.w - 14, g.h - 14],
  ] as const)
    g.fill(cream, x, y, 4, 4);
  g.noise(0.14);
};

const picture: Draw = (g) => {
  // A moody seascape at dusk: sky, mountains, sea, a little moon.
  for (let y = 0; y < g.h * 0.55; y++) g.fill(0x2a3a6a, 0, y, g.w, 1, 0.7 + (y / g.h) * 1.1);
  g.fill(0xf0e0a0, 44, 7, 5, 5);
  g.ctx.fillStyle = '#2b3b2b';
  g.ctx.beginPath();
  g.ctx.moveTo(0, g.h * 0.55);
  g.ctx.lineTo(14, g.h * 0.3);
  g.ctx.lineTo(26, g.h * 0.45);
  g.ctx.lineTo(38, g.h * 0.25);
  g.ctx.lineTo(g.w, g.h * 0.55);
  g.ctx.fill();
  for (let y = Math.floor(g.h * 0.55); y < g.h; y++)
    g.fill(0x1f3a50, 0, y, g.w, 1, 0.8 + g.rand() * 0.3);
  g.noise(0.1);
};

const brass: Draw = (g) => {
  g.fill(0xc9a227);
  for (let y = 0; y < g.h; y += 3) g.fill(0xc9a227, 0, y, g.w, 1, 1.2);
  g.noise(0.1);
};

const steel: Draw = (g) => {
  g.fill(0x5a6068);
  g.noise(0.08);
  g.bevel(0, 0, g.w, g.h, 0x5a6068, true, 2);
};

const outlet: Draw = (g) => {
  g.fill(0xeeeae0);
  g.bevel(0, 0, g.w, g.h, 0xeeeae0, true, 1);
  g.fill(0x202020, 5, 4, 1, 3);
  g.fill(0x202020, 10, 4, 1, 3);
  g.fill(0x202020, 5, 10, 1, 3);
  g.fill(0x202020, 10, 10, 1, 3);
};

const safeFront: Draw = (g) => {
  steel(g);
  // Dial.
  g.ctx.fillStyle = '#c8c8c8';
  g.ctx.beginPath();
  g.ctx.arc(g.w / 2, g.h / 2, 8, 0, Math.PI * 2);
  g.ctx.fill();
  g.ctx.fillStyle = '#303030';
  g.ctx.beginPath();
  g.ctx.arc(g.w / 2, g.h / 2, 4, 0, Math.PI * 2);
  g.ctx.fill();
  for (let a = 0; a < 12; a++) {
    const x = g.w / 2 + Math.cos((a / 12) * Math.PI * 2) * 6.5;
    const y = g.h / 2 + Math.sin((a / 12) * Math.PI * 2) * 6.5;
    g.fill(0x303030, Math.round(x), Math.round(y), 1, 1);
  }
  g.fill(0xb0b0b0, g.w - 9, g.h / 2 - 1, 6, 2);
};

// ---------------------------------------------------------------- registry

export const TEXTURE_DEFS = {
  wall0: { w: 64, h: 64, draw: wallpaper(0x7f93a8, 0x5f7088, 0) },
  wall1: { w: 64, h: 64, draw: wallpaper(0x8fa07c, 0x6c7d5a, 1) },
  wall2: { w: 64, h: 64, draw: wallpaper(0xc8b48c, 0x9a7a52, 2) },
  floor0: { w: 64, h: 64, draw: checker },
  floor1: { w: 64, h: 64, draw: planks },
  floor2: { w: 64, h: 64, draw: carpet },
  ceiling: { w: 64, h: 64, draw: ceilingTiles },
  door: { w: 64, h: 128, draw: doorPanels },
  concrete: { w: 64, h: 64, draw: concrete },
  brick: { w: 64, h: 64, draw: brick },
  metal: { w: 16, h: 16, draw: metal },
  lamp: { w: 32, h: 32, draw: lamp },
  trim: { w: 32, h: 32, draw: trim },
  wood: { w: 32, h: 64, draw: furnitureWood },
  rug: { w: 64, h: 48, draw: rug },
  picture: { w: 64, h: 48, draw: picture },
  brass: { w: 16, h: 16, draw: brass },
  steel: { w: 32, h: 32, draw: steel },
  outlet: { w: 16, h: 16, draw: outlet },
  safe: { w: 32, h: 32, draw: safeFront },
} satisfies Record<string, { w: number; h: number; draw: Draw }>;

export type TextureName = keyof typeof TEXTURE_DEFS;

/** Animated TV static, redrawn a few times a second while a TV is on screen. */
export class StaticTexture {
  readonly texture: THREE.CanvasTexture;
  private painter: Painter;
  private next = 0;
  constructor(w = 48, h = 36) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    this.painter = new Painter(canvas.getContext('2d', { willReadFrequently: true })!, w, h, 7);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.update(0);
  }
  update(now: number): void {
    if (now < this.next) return;
    this.next = now + 70;
    const g = this.painter;
    const img = g.ctx.createImageData(g.w, g.h);
    const roll = Math.floor(now / 40) % g.h;
    for (let i = 0; i < img.data.length; i += 4) {
      const row = i / 4 / g.w;
      const band = Math.abs(row - roll) < 3 ? 40 : 0;
      const v = 60 + g.rand() * 150 + band;
      img.data[i] = v * 0.85;
      img.data[i + 1] = v;
      img.data[i + 2] = v * 0.95;
      img.data[i + 3] = 255;
    }
    g.ctx.putImageData(img, 0, 0);
    this.texture.needsUpdate = true;
  }
}

const cache = new Map<TextureName, THREE.CanvasTexture>();

export function texture(name: TextureName): THREE.CanvasTexture {
  let t = cache.get(name);
  if (!t) {
    const def = TEXTURE_DEFS[name];
    let seed = 0;
    for (const c of name) seed = (seed * 31 + c.charCodeAt(0)) | 0;
    t = canvasTexture(def.w, def.h, seed, def.draw);
    cache.set(name, t);
  }
  return t;
}

const customCache = new Map<string, THREE.CanvasTexture>();

/** A texture drawn by the caller, cached by key (faces, per-avatar details). */
export function customTexture(key: string, w: number, h: number, draw: Draw): THREE.CanvasTexture {
  let t = customCache.get(key);
  if (!t) {
    t = canvasTexture(w, h, key.length * 7919, draw);
    customCache.set(key, t);
  }
  return t;
}
