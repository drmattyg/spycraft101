import type { EffectKind, EffectTimes } from '@spycraft/shared';

/**
 * What your own status effects look like on screen: flickering orange edges
 * when on fire, green edges when poisoned, white crackle when stunned, cobwebs
 * across the corners when webbed, and a blurry, colour-shifted, dark view when woozy.
 * The view sway and shake are in the scene.
 */

/** CSS filter on the game view while woozy (fart gas): blurry, sickly and dark. */
const WOOZY_FILTER = 'blur(1.6px) saturate(1.6) hue-rotate(35deg) brightness(0.3)';

function cobwebs(): string {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 288;
  const g = c.getContext('2d');
  if (!g) return '';
  g.strokeStyle = 'rgba(250,250,255,0.85)';
  // A web in each corner: spokes and sagging threads between them.
  for (const [cx, cy, a0] of [
    [0, 0, 0],
    [512, 0, Math.PI / 2],
    [512, 288, Math.PI],
    [0, 288, (3 * Math.PI) / 2],
  ] as const) {
    const spokes = 6;
    const len = 190;
    const ends: [number, number][] = [];
    g.lineWidth = 1.6;
    for (let i = 0; i <= spokes; i++) {
      const a = a0 + (i / spokes) * (Math.PI / 2);
      const x = cx + Math.cos(a) * len;
      const y = cy + Math.sin(a) * len;
      ends.push([x, y]);
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(x, y);
      g.stroke();
    }
    g.lineWidth = 1;
    for (let r = 0.15; r < 1; r += 0.13) {
      g.beginPath();
      for (let i = 0; i < spokes; i++) {
        const [x0, y0] = ends[i]!;
        const [x1, y1] = ends[i + 1]!;
        const ax = cx + (x0 - cx) * r;
        const ay = cy + (y0 - cy) * r;
        const bx = cx + (x1 - cx) * r;
        const by = cy + (y1 - cy) * r;
        // Sag towards the corner.
        const mx = (ax + bx) / 2 + (cx - (ax + bx) / 2) * 0.12;
        const my = (ay + by) / 2 + (cy - (ay + by) / 2) * 0.12;
        if (i === 0) g.moveTo(ax, ay);
        g.quadraticCurveTo(mx, my, bx, by);
      }
      g.stroke();
    }
  }
  return `url(${c.toDataURL()})`;
}

export class StatusFx {
  readonly el = document.createElement('div');
  private layers: Record<Exclude<EffectKind, 'woozy'>, HTMLElement>;
  private woozy = false;

  constructor(private view: HTMLElement) {
    this.el.id = 'status-fx';
    const layer = (kind: string) => {
      const d = document.createElement('div');
      d.className = `fx fx-${kind}`;
      this.el.append(d);
      return d;
    };
    this.layers = {
      burning: layer('burning'),
      poisoned: layer('poisoned'),
      stunned: layer('stunned'),
      webbed: layer('webbed'),
    };
    this.layers.webbed.style.backgroundImage = cobwebs();
  }

  update(fx: EffectTimes, dead: boolean): void {
    for (const [k, el] of Object.entries(this.layers)) {
      el.classList.toggle('on', !dead && fx[k as EffectKind] > 0);
    }
    const woozy = !dead && fx.woozy > 0;
    if (woozy !== this.woozy) {
      this.woozy = woozy;
      this.view.style.filter = woozy ? WOOZY_FILTER : '';
    }
  }
}
