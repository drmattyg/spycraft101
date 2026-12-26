import type * as THREE from 'three';
import { customTexture, type Painter } from './textures.ts';

/**
 * A funny theme for every room, shown on its wallpaper: sharks, flowers, heavy metal and so on.
 * Themes are picked per room from the building seed, so every player sees the same rooms and
 * each match shuffles them. Patterns are drawn in code, comic style: flat colours, ink outlines.
 */

type Ctx = CanvasRenderingContext2D;
/** Draws one motif centred on (0, 0), about 40 px across. */
type Motif = (c: Ctx, rand: () => number, i: number) => void;

interface Theme {
  name: string;
  /** Wallpaper background colour. */
  bg: string;
  /** Background pattern under the motifs (stripes, dots), optional. */
  under?: (c: Ctx, g: Painter) => void;
  motif: Motif;
  /** Motifs per row and rows per tile; rows are staggered by half a step. */
  grid: [number, number];
  /** Random tilt of each motif, radians. */
  tilt?: number;
}

/** Wallpaper texture size in pixels and metres covered by one repeat. */
export const WALLPAPER = { px: 128, tile: 2.5 };
const INK = '#1a1420';

function outline(c: Ctx, fill: string, w = 2.5): void {
  c.fillStyle = fill;
  c.fill();
  c.lineWidth = w;
  c.strokeStyle = INK;
  c.lineJoin = 'round';
  c.stroke();
}

function ellipse(c: Ctx, x: number, y: number, rx: number, ry: number, rot = 0): void {
  c.beginPath();
  c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
}

function star(c: Ctx, x: number, y: number, r: number, points = 5, inner = 0.45): void {
  c.beginPath();
  for (let i = 0; i <= points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 ? r * inner : r;
    c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  c.closePath();
}

function stripes(color: string, w: number, gap: number, angle = 0) {
  return (c: Ctx, g: Painter) => {
    c.save();
    c.translate(g.w / 2, g.h / 2);
    c.rotate(angle);
    c.fillStyle = color;
    for (let x = -g.w; x < g.w; x += w + gap) c.fillRect(x, -g.h, w, g.h * 2);
    c.restore();
  };
}

function dots(color: string, r: number, step: number) {
  return (c: Ctx, g: Painter) => {
    c.fillStyle = color;
    for (let y = 0; y < g.h; y += step)
      for (let x = (y / step) % 2 ? step / 2 : 0; x < g.w; x += step) {
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fill();
      }
  };
}

const THEMES: Theme[] = [
  {
    name: 'Shark tank',
    bg: '#3a8fd0',
    under: stripes('#4aa0e0', 6, 10),
    grid: [2, 3],
    motif: (c) => {
      // A grinning shark swimming left.
      c.beginPath();
      c.moveTo(-26, 0);
      c.quadraticCurveTo(-10, -14, 16, -6);
      c.lineTo(28, -14);
      c.lineTo(24, 0);
      c.lineTo(28, 12);
      c.lineTo(16, 5);
      c.quadraticCurveTo(-8, 12, -26, 0);
      outline(c, '#8a9aac');
      c.beginPath();
      c.moveTo(-2, -9);
      c.lineTo(4, -22);
      c.lineTo(10, -7);
      outline(c, '#8a9aac');
      c.beginPath();
      c.moveTo(-24, 2);
      c.quadraticCurveTo(-10, 8, 6, 3);
      outline(c, '#ffffff', 1.5);
      c.fillStyle = INK;
      c.beginPath();
      c.arc(-15, -4, 2, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = INK;
      c.lineWidth = 1;
      for (let i = 0; i < 5; i++) {
        c.beginPath();
        c.moveTo(-21 + i * 5, 3);
        c.lineTo(-19 + i * 5, 6);
        c.stroke();
      }
    },
  },
  {
    name: 'Flower power',
    bg: '#f6c8d8',
    under: dots('#f0b0c8', 3, 16),
    grid: [3, 3],
    tilt: 1,
    motif: (c, _g, i) => {
      const petals = ['#ff5a8a', '#ffd040', '#a070ff', '#ff8a30'][i % 4]!;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        ellipse(c, Math.cos(a) * 10, Math.sin(a) * 10, 9, 6, a);
        outline(c, petals, 2);
      }
      ellipse(c, 0, 0, 7, 7);
      outline(c, '#ffe060', 2);
    },
  },
  {
    name: 'Heavy metal',
    bg: '#16141a',
    grid: [2, 2],
    motif: (c, _g, i) => {
      if (i % 2) {
        // Lightning bolt.
        c.beginPath();
        c.moveTo(6, -26);
        c.lineTo(-10, 2);
        c.lineTo(0, 2);
        c.lineTo(-6, 26);
        c.lineTo(12, -6);
        c.lineTo(2, -6);
        c.closePath();
        outline(c, '#ffd020');
        return;
      }
      // Flaming skull.
      for (let k = -2; k <= 2; k++) {
        c.beginPath();
        c.moveTo(k * 7 - 6, -6);
        c.quadraticCurveTo(k * 7, -30 - Math.abs(k) * -4, k * 7 + 6, -6);
        outline(c, k % 2 ? '#ff7a10' : '#ffc020', 1.5);
      }
      ellipse(c, 0, 0, 15, 14);
      outline(c, '#f0ece0');
      c.beginPath();
      c.rect(-8, 10, 16, 9);
      outline(c, '#f0ece0');
      c.fillStyle = INK;
      for (const x of [-6, 6]) {
        ellipse(c, x, 1, 4.5, 5);
        c.fill();
      }
      c.fillRect(-1, 7, 2, 4);
      for (let x = -5; x <= 5; x += 3.3) c.fillRect(x, 12, 1, 7);
    },
  },
  {
    name: 'Disco inferno',
    bg: '#4a1a7a',
    under: stripes('#5a2a90', 4, 12, 0.6),
    grid: [2, 2],
    tilt: 0.3,
    motif: (c, _g, i) => {
      if (i % 2) {
        star(c, 0, 0, 14, 4, 0.3);
        outline(c, '#ffffff', 1.5);
        return;
      }
      ellipse(c, 0, 0, 18, 18);
      outline(c, '#c8ccd8');
      c.save();
      c.clip();
      for (let y = -18; y < 18; y += 5)
        for (let x = -18; x < 18; x += 5) {
          c.fillStyle = (x + y) % 3 ? '#e8ecf8' : '#8a90a8';
          c.fillRect(x, y, 4, 4);
        }
      c.restore();
      c.strokeStyle = INK;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(0, -18);
      c.lineTo(0, -32);
      c.stroke();
    },
  },
  {
    name: 'Leopard lounge',
    bg: '#e8b058',
    grid: [3, 3],
    tilt: 3,
    motif: (c, rand) => {
      c.fillStyle = INK;
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + rand();
        ellipse(c, Math.cos(a) * 9, Math.sin(a) * 9, 6, 3.8, a);
        c.fill();
      }
      ellipse(c, 0, 0, 6, 4.5);
      c.fillStyle = '#b87830';
      c.fill();
    },
  },
  {
    name: 'Outer space',
    bg: '#101838',
    under: (c, g) => {
      c.fillStyle = '#ffffff';
      for (let k = 0; k < 40; k++) c.fillRect(g.rand() * g.w, g.rand() * g.h, 1.5, 1.5);
    },
    grid: [2, 2],
    motif: (c, _g, i) => {
      if (i % 2) {
        // Ringed planet.
        ellipse(c, 0, 0, 13, 13);
        outline(c, '#ff9a40');
        ellipse(c, 0, 0, 24, 6, -0.3);
        c.lineWidth = 3;
        c.strokeStyle = '#ffe080';
        c.stroke();
        return;
      }
      // Rocket.
      c.beginPath();
      c.moveTo(0, -24);
      c.quadraticCurveTo(10, -10, 8, 12);
      c.lineTo(-8, 12);
      c.quadraticCurveTo(-10, -10, 0, -24);
      outline(c, '#e8e8f0');
      ellipse(c, 0, -6, 4, 4);
      outline(c, '#40c0ff', 1.5);
      for (const s of [-1, 1]) {
        c.beginPath();
        c.moveTo(s * 8, 2);
        c.lineTo(s * 14, 16);
        c.lineTo(s * 7, 12);
        outline(c, '#e03030', 1.5);
      }
      c.beginPath();
      c.moveTo(-5, 13);
      c.lineTo(0, 26);
      c.lineTo(5, 13);
      outline(c, '#ffb020', 1.5);
    },
  },
  {
    name: 'Cat lady',
    bg: '#c8e8d8',
    under: dots('#b0d8c4', 2.5, 12),
    grid: [3, 3],
    motif: (c, _g, i) => {
      const fur = ['#f09040', '#606068', '#f4f0e8'][i % 3]!;
      for (const s of [-1, 1]) {
        c.beginPath();
        c.moveTo(s * 4, -8);
        c.lineTo(s * 12, -18);
        c.lineTo(s * 13, -4);
        outline(c, fur, 2);
      }
      ellipse(c, 0, 0, 14, 11);
      outline(c, fur);
      c.fillStyle = INK;
      for (const s of [-1, 1]) {
        ellipse(c, s * 5, -1, 1.8, 3);
        c.fill();
      }
      c.fillStyle = '#ff8aa0';
      c.beginPath();
      c.moveTo(-2, 3);
      c.lineTo(2, 3);
      c.lineTo(0, 5);
      c.fill();
      c.strokeStyle = INK;
      c.lineWidth = 0.8;
      for (const s of [-1, 1])
        for (const dy of [3, 6]) {
          c.beginPath();
          c.moveTo(s * 4, 5);
          c.lineTo(s * 16, dy);
          c.stroke();
        }
    },
  },
  {
    name: 'Money room',
    bg: '#2a7a40',
    grid: [2, 4],
    tilt: 0.4,
    motif: (c) => {
      c.beginPath();
      c.rect(-24, -11, 48, 22);
      outline(c, '#a8d8a0', 2);
      ellipse(c, 0, 0, 8, 8);
      outline(c, '#d8f0d0', 1.5);
      c.fillStyle = '#1a5a28';
      c.font = "900 13px 'Arial Black', sans-serif";
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('$', 0, 1);
      c.font = "900 8px 'Arial Black', sans-serif";
      c.fillText('100', -15, -4);
      c.fillText('100', 15, 5);
    },
  },
  {
    name: 'Pizza party',
    bg: '#f8f0d8',
    under: stripes('#f0d8c0', 8, 8),
    grid: [3, 3],
    tilt: 3,
    motif: (c) => {
      c.beginPath();
      c.moveTo(0, 18);
      c.lineTo(-14, -14);
      c.quadraticCurveTo(0, -20, 14, -14);
      c.closePath();
      outline(c, '#ffc840');
      c.beginPath();
      c.moveTo(-14, -14);
      c.quadraticCurveTo(0, -22, 14, -14);
      c.lineWidth = 5;
      c.strokeStyle = '#c88a40';
      c.stroke();
      for (const [x, y] of [
        [-4, -6],
        [5, -8],
        [0, 4],
      ] as const) {
        ellipse(c, x, y, 3.5, 3.5);
        outline(c, '#d83020', 1.2);
      }
    },
  },
  {
    name: 'Flamingo beach',
    bg: '#9ae0e0',
    under: stripes('#b0ecea', 10, 10, Math.PI / 2),
    grid: [3, 2],
    motif: (c) => {
      c.strokeStyle = '#e8608a';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(-2, 8);
      c.lineTo(-2, 28);
      c.moveTo(3, 8);
      c.lineTo(5, 20);
      c.lineTo(0, 22);
      c.stroke();
      ellipse(c, 0, 2, 12, 8, -0.2);
      outline(c, '#ff7aa0');
      c.beginPath();
      c.moveTo(-8, -2);
      c.bezierCurveTo(-14, -10, -2, -16, -8, -24);
      c.lineWidth = 3;
      c.strokeStyle = '#ff7aa0';
      c.stroke();
      ellipse(c, -6, -25, 4, 3.5);
      outline(c, '#ff7aa0', 1.5);
      c.beginPath();
      c.moveTo(-3, -25);
      c.lineTo(3, -22);
      c.lineTo(-2, -22);
      outline(c, INK, 1);
    },
  },
  {
    name: 'Going bananas',
    bg: '#5a3a8a',
    under: dots('#6a4a9a', 4, 18),
    grid: [3, 3],
    tilt: 3,
    motif: (c) => {
      c.beginPath();
      c.moveTo(-16, -8);
      c.quadraticCurveTo(0, 18, 16, -8);
      c.quadraticCurveTo(0, 6, -16, -8);
      outline(c, '#ffe040');
      c.fillStyle = '#5a3a20';
      c.fillRect(14, -10, 4, 4);
    },
  },
  {
    name: 'Rubber ducky',
    bg: '#a8d8f8',
    under: (c, g) => {
      c.strokeStyle = '#90c8f0';
      c.lineWidth = 2;
      for (let y = 8; y < g.h; y += 16) {
        c.beginPath();
        for (let x = 0; x <= g.w; x += 4) c.lineTo(x, y + Math.sin((x / g.w) * Math.PI * 4) * 3);
        c.stroke();
      }
    },
    grid: [3, 3],
    motif: (c) => {
      ellipse(c, 2, 5, 15, 9);
      outline(c, '#ffd820');
      ellipse(c, -6, -8, 8, 8);
      outline(c, '#ffd820');
      c.beginPath();
      c.moveTo(-13, -8);
      c.lineTo(-21, -6);
      c.lineTo(-13, -4);
      outline(c, '#ff8a20', 1.5);
      c.fillStyle = INK;
      c.beginPath();
      c.arc(-8, -10, 1.6, 0, Math.PI * 2);
      c.fill();
    },
  },
  {
    name: 'Love shack',
    bg: '#ffd0e0',
    under: dots('#ffc0d4', 2, 10),
    grid: [3, 3],
    tilt: 0.6,
    motif: (c, _g, i) => {
      c.beginPath();
      c.moveTo(0, 14);
      c.bezierCurveTo(-24, -2, -12, -22, 0, -8);
      c.bezierCurveTo(12, -22, 24, -2, 0, 14);
      outline(c, i % 2 ? '#e02050' : '#ff6090');
    },
  },
  {
    name: 'Robot factory',
    bg: '#8a9098',
    under: (c, g) => {
      c.strokeStyle = '#7a8088';
      c.lineWidth = 1;
      for (let x = 0; x < g.w; x += 16) {
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x, g.h);
        c.stroke();
      }
      for (let y = 0; y < g.h; y += 16) {
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(g.w, y);
        c.stroke();
      }
    },
    grid: [2, 2],
    motif: (c) => {
      c.beginPath();
      c.rect(-12, -14, 24, 20);
      outline(c, '#d0d4dc');
      c.beginPath();
      c.rect(-8, 6, 16, 14);
      outline(c, '#b0b4bc');
      for (const s of [-1, 1]) {
        ellipse(c, s * 5, -6, 3.5, 3.5);
        outline(c, '#ff3030', 1.5);
      }
      c.beginPath();
      c.rect(-6, 0, 12, 3);
      outline(c, INK, 1);
      c.strokeStyle = INK;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(0, -14);
      c.lineTo(0, -22);
      c.stroke();
      ellipse(c, 0, -23, 2.5, 2.5);
      outline(c, '#ffd020', 1.5);
    },
  },
  {
    name: 'Pirate cove',
    bg: '#2a2228',
    under: stripes('#3a3036', 4, 20, -0.5),
    grid: [2, 2],
    motif: (c) => {
      for (const r of [0.7, -0.7]) {
        c.save();
        c.rotate(r);
        c.beginPath();
        c.rect(-20, -2.5, 40, 5);
        outline(c, '#f0ece0', 1.5);
        c.restore();
      }
      ellipse(c, 0, -4, 11, 10);
      outline(c, '#f0ece0');
      c.fillStyle = INK;
      for (const x of [-4, 4]) {
        ellipse(c, x, -4, 3, 3.5);
        c.fill();
      }
      c.beginPath();
      c.moveTo(-12, -9);
      c.quadraticCurveTo(0, -24, 12, -9);
      outline(c, '#c02020', 1.5);
    },
  },
  {
    name: 'Wild west',
    bg: '#e8c890',
    under: dots('#dcb878', 2, 14),
    grid: [3, 2],
    motif: (c, _g, i) => {
      if (i % 2) {
        star(c, 0, 0, 13);
        outline(c, '#d8a830');
        return;
      }
      c.beginPath();
      c.roundRect(-5, -22, 10, 42, 5);
      outline(c, '#4a9a40');
      c.beginPath();
      c.moveTo(-5, 2);
      c.lineTo(-14, 2);
      c.lineTo(-14, -12);
      c.moveTo(5, -4);
      c.lineTo(14, -4);
      c.lineTo(14, -16);
      c.lineWidth = 7;
      c.strokeStyle = INK;
      c.stroke();
      c.lineWidth = 4;
      c.strokeStyle = '#4a9a40';
      c.stroke();
    },
  },
  {
    name: 'Groovy',
    bg: '#ff9a30',
    under: (c, g) => {
      const cols = ['#ff7a20', '#ffc040', '#e04a80', '#ff9a30'];
      for (let k = 6; k >= 1; k--) {
        c.fillStyle = cols[k % 4]!;
        for (const [x, y] of [
          [0, 0],
          [g.w, 0],
          [0, g.h],
          [g.w, g.h],
          [g.w / 2, g.h / 2],
        ] as const) {
          c.beginPath();
          c.arc(x, y, k * 11, 0, Math.PI * 2);
          c.fill();
        }
      }
    },
    grid: [2, 2],
    motif: (c) => {
      ellipse(c, 0, 0, 10, 10);
      outline(c, '#ffe040', 2);
      c.fillStyle = INK;
      for (const x of [-3.5, 3.5]) c.fillRect(x - 1, -4, 2, 4);
      c.beginPath();
      c.arc(0, 1, 5.5, 0.2, Math.PI - 0.2);
      c.lineWidth = 1.5;
      c.strokeStyle = INK;
      c.stroke();
    },
  },
  {
    name: 'Donut shop',
    bg: '#f8e0c8',
    under: stripes('#f8ccd8', 12, 12),
    grid: [3, 3],
    tilt: 3,
    motif: (c, rand, i) => {
      ellipse(c, 0, 0, 15, 15);
      outline(c, '#d0904a');
      ellipse(c, 0, 0, 12, 12);
      outline(c, ['#ff80b0', '#6a3a20', '#f8f0f0'][i % 3]!, 1.5);
      ellipse(c, 0, 0, 5, 5);
      c.fillStyle = '#f8e0c8';
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = INK;
      c.stroke();
      const sprinkles = ['#ff3040', '#30a0ff', '#ffe020', '#40d060'];
      for (let k = 0; k < 8; k++) {
        const a = rand() * Math.PI * 2;
        const r = 7 + rand() * 3;
        c.fillStyle = sprinkles[k % 4]!;
        c.save();
        c.translate(Math.cos(a) * r, Math.sin(a) * r);
        c.rotate(rand() * 3);
        c.fillRect(-2, -0.7, 4, 1.4);
        c.restore();
      }
    },
  },
];

export const THEME_COUNT = THEMES.length;

function seeded(seed: number): () => number {
  let s = Math.imul(seed, 2654435761) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function draw(t: Theme): (g: Painter) => void {
  return (g) => {
    const c = g.ctx;
    c.fillStyle = t.bg;
    c.fillRect(0, 0, g.w, g.h);
    t.under?.(c, g);
    const [nx, ny] = t.grid;
    const sx = g.w / nx;
    const sy = g.h / ny;
    let i = 0;
    for (let row = 0; row < ny; row++) {
      for (let col = 0; col < nx; col++) {
        const x = (col + 0.5 + (row % 2) * 0.5) * sx;
        const y = (row + 0.5) * sy;
        const rot = t.tilt ? (g.rand() - 0.5) * t.tilt : 0;
        const k = i++;
        // Draw wrapped copies too, so motifs crossing the edge tile seamlessly.
        for (const dx of [-g.w, 0, g.w])
          for (const dy of [-g.h, 0, g.h]) {
            c.save();
            c.translate(x + dx, y + dy);
            c.rotate(rot);
            const s = Math.min(sx, sy) / 48;
            c.scale(s, s);
            // Same random details on every copy of this motif.
            t.motif(c, seeded(k + 1), k);
            c.restore();
          }
      }
    }
    g.noise(0.04);
  };
}

/**
 * Which theme each room gets: a shuffle of the theme list seeded by the building, so no two
 * rooms on a floor match and the order changes between matches.
 */
export function roomThemes(seed: number, rooms: number): number[] {
  const order = Array.from({ length: THEMES.length }, (_, i) => i);
  let s = seed >>> 0 || 1;
  for (let i = order.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return Array.from({ length: rooms }, (_, r) => order[r % order.length]!);
}

export function themeName(theme: number): string {
  return THEMES[theme]?.name ?? '';
}

export function wallpaperTexture(theme: number): THREE.Texture {
  const t = THEMES[theme % THEMES.length]!;
  return customTexture(`wallpaper:${t.name}`, WALLPAPER.px, WALLPAPER.px, draw(t));
}
