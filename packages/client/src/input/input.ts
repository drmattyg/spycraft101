import { BUTTON, wrapAngle } from '@spycraft/shared';

/** Device-independent player intent. Keyboard/mouse feed it now; gamepad and touch later. */
export interface Actions {
  moveX: number;
  moveZ: number;
  yaw: number;
  /** Held buttons, see BUTTON. */
  buttons: number;
}

/** One-shot presses, consumed by the game loop. */
export type Press =
  | 'use'
  | 'useKey'
  | 'map'
  | 'nextWeapon'
  | 'placeTrap'
  | 'scanner'
  | 'craft'
  | 'cancel'
  | 'slot1'
  | 'slot2'
  | 'slot3'
  | 'slot4'
  | 'slot5';

const MOUSE_SENSITIVITY = 0.0025;
const KEY_TURN_SPEED = 2.5; // rad/s for Q/E-less arrow turning

export class InputController {
  readonly actions: Actions = { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 };
  private keys = new Set<string>();
  private mouseFire = false;
  private presses: Press[] = [];

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (!e.repeat) {
        if (e.code === 'KeyE') this.presses.push('use');
        if (e.code === 'KeyM') this.presses.push('map');
        if (e.code === 'KeyF') this.presses.push('useKey');
        if (e.code === 'KeyQ') this.presses.push('nextWeapon');
        if (e.code === 'KeyT') this.presses.push('placeTrap');
        if (e.code === 'KeyG') this.presses.push('scanner');
        if (e.code === 'Tab') this.presses.push('craft');
        if (e.code === 'KeyX' || e.code === 'Escape') this.presses.push('cancel');
        const digit = /^Digit([1-5])$/.exec(e.code);
        if (digit) this.presses.push(`slot${digit[1]}` as Press);
      }
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      this.keys.add(e.code);
      this.update();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      this.update();
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseFire = false;
      this.update();
    });
    canvas.addEventListener('mousedown', (e) => {
      if (document.pointerLockElement !== canvas) {
        void canvas.requestPointerLock?.();
        return;
      }
      if (e.button === 0) this.mouseFire = true;
      this.update();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseFire = false;
      this.update();
    });
    canvas.addEventListener('wheel', (e) => {
      if (document.pointerLockElement === canvas && e.deltaY !== 0) this.presses.push('nextWeapon');
    });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas) return;
      this.actions.yaw = wrapAngle(this.actions.yaw - e.movementX * MOUSE_SENSITIVITY);
    });
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Call once per frame. Applies keyboard turning and returns presses since the last call. */
  poll(dtSeconds: number): Press[] {
    const k = (c: string) => (this.keys.has(c) ? 1 : 0);
    const turn = k('ArrowLeft') - k('ArrowRight');
    if (turn) this.actions.yaw = wrapAngle(this.actions.yaw + turn * KEY_TURN_SPEED * dtSeconds);
    const p = this.presses;
    this.presses = [];
    return p;
  }

  private update(): void {
    const k = (c: string) => (this.keys.has(c) ? 1 : 0);
    this.actions.moveX = k('KeyD') - k('KeyA');
    this.actions.moveZ = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown');
    // Ctrl also fires, for trackpads and for tests without pointer lock.
    const fire = this.mouseFire || this.keys.has('ControlLeft') || this.keys.has('KeyJ');
    this.actions.buttons = (this.keys.has('Space') ? BUTTON.jump : 0) | (fire ? BUTTON.fire : 0);
  }
}
