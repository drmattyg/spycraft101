import { BUTTON } from '@spycraft/shared';
import type { Press } from './input.ts';

const STICK_RADIUS = 55; // px of thumb travel for full speed
const LOOK_SENSITIVITY = 0.006; // rad per px dragged

/** On-screen controls: left thumb stick, drag on the right to turn, and buttons. */
export class TouchControls {
  moveX = 0;
  moveZ = 0;
  buttons = 0;
  /** Yaw change since the last poll, in radians. */
  turn = 0;
  /** Pitch change since the last poll, in radians. */
  tilt = 0;
  readonly root: HTMLElement;
  private stickId: number | null = null;
  private stickOrigin = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = 0;
  private lookLastY = 0;
  private knob: HTMLElement;
  private base: HTMLElement;

  constructor(private readonly push: (p: Press) => void) {
    this.root = Object.assign(document.createElement('div'), { id: 'touch' });
    this.base = Object.assign(document.createElement('div'), { className: 'stick' });
    this.knob = Object.assign(document.createElement('div'), { className: 'knob' });
    this.base.append(this.knob);
    this.base.hidden = true;
    const zone = Object.assign(document.createElement('div'), { className: 'zone' });
    zone.addEventListener('touchstart', (e) => this.start(e), { passive: false });
    zone.addEventListener('touchmove', (e) => this.move(e), { passive: false });
    zone.addEventListener('touchend', (e) => this.end(e));
    zone.addEventListener('touchcancel', (e) => this.end(e));
    const big = Object.assign(document.createElement('div'), { className: 'big' });
    big.append(
      this.held('FIRE', BUTTON.fire, 'fire'),
      this.held('JUMP', BUTTON.jump, 'jump'),
      this.tap('USE', 'use', 'use'),
    );
    const row = Object.assign(document.createElement('div'), { className: 'row' });
    row.append(
      // Weapons and the bag are on the hotbar at the bottom of the screen.
      this.tap('🔑 KEY', 'useKey'),
      this.tap('🪤 TRAP', 'placeTrap'),
      this.tap('📡 SCAN', 'scanner'),
      this.tap('✂️ SNIP', 'disarm'),
      this.tap('🗺️ MAP', 'map'),
      this.tap('✕', 'cancel'),
      this.tap('?', 'help'),
    );
    this.root.append(zone, this.base, big, row);
  }

  /** True on phones and tablets, or with ?touch=1 for testing on a laptop. */
  static wanted(): boolean {
    return (
      new URLSearchParams(location.search).get('touch') === '1' ||
      matchMedia('(pointer: coarse)').matches
    );
  }

  private held(label: string, bit: number, cls: string): HTMLElement {
    const b = Object.assign(document.createElement('button'), {
      textContent: label,
      className: cls,
    });
    const on = (e: Event) => {
      e.preventDefault();
      this.buttons |= bit;
    };
    const off = () => (this.buttons &= ~bit);
    b.addEventListener('touchstart', on, { passive: false });
    b.addEventListener('touchend', off);
    b.addEventListener('touchcancel', off);
    return b;
  }

  private tap(label: string, press: Press, cls = ''): HTMLElement {
    const b = Object.assign(document.createElement('button'), {
      textContent: label,
      className: cls,
    });
    b.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        this.push(press);
      },
      { passive: false },
    );
    return b;
  }

  private start(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      if (t.clientX < window.innerWidth * 0.45 && this.stickId === null) {
        this.stickId = t.identifier;
        this.stickOrigin = { x: t.clientX, y: t.clientY };
        this.base.hidden = false;
        this.base.style.left = `${t.clientX}px`;
        this.base.style.top = `${t.clientY}px`;
        this.setKnob(0, 0);
      } else if (this.lookId === null) {
        this.lookId = t.identifier;
        this.lookLast = t.clientX;
        this.lookLastY = t.clientY;
      }
    }
  }

  private move(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.stickId) {
        let dx = t.clientX - this.stickOrigin.x;
        let dy = t.clientY - this.stickOrigin.y;
        const len = Math.hypot(dx, dy);
        if (len > STICK_RADIUS) {
          dx = (dx / len) * STICK_RADIUS;
          dy = (dy / len) * STICK_RADIUS;
        }
        this.setKnob(dx, dy);
        this.moveX = dx / STICK_RADIUS;
        this.moveZ = -dy / STICK_RADIUS;
      } else if (t.identifier === this.lookId) {
        this.turn -= (t.clientX - this.lookLast) * LOOK_SENSITIVITY;
        this.tilt -= (t.clientY - this.lookLastY) * LOOK_SENSITIVITY;
        this.lookLast = t.clientX;
        this.lookLastY = t.clientY;
      }
    }
  }

  private end(e: TouchEvent): void {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.stickId) {
        this.stickId = null;
        this.moveX = 0;
        this.moveZ = 0;
        this.base.hidden = true;
      }
      if (t.identifier === this.lookId) this.lookId = null;
    }
  }

  private setKnob(dx: number, dy: number): void {
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  /** Tilt accumulated since the last call. */
  takeTilt(): number {
    const t = this.tilt;
    this.tilt = 0;
    return t;
  }

  /** Turn accumulated since the last call. */
  takeTurn(): number {
    const t = this.turn;
    this.turn = 0;
    return t;
  }
}
