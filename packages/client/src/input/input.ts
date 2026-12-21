import { BUTTON, TUNING, clamp, wrapAngle } from '@spycraft/shared';
import { TouchControls } from './touch.ts';

/** Device-independent player intent. Keyboard/mouse feed it now; gamepad and touch later. */
export interface Actions {
  moveX: number;
  moveZ: number;
  yaw: number;
  /** Look up (+) or down (-), radians. */
  pitch: number;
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
  | 'disarm'
  | 'craft'
  | 'keys'
  | 'cancel'
  | 'help'
  | 'slot1'
  | 'slot2'
  | 'slot3'
  | 'slot4'
  | 'slot5'
  | 'slot6'
  | 'slot7'
  | 'slot8'
  | 'slot9';

const MOUSE_SENSITIVITY = 0.0025;
const KEY_TURN_SPEED = 2.5; // rad/s for Q/E-less arrow turning
const STICK_TURN_SPEED = 3.2; // rad/s at full right-stick deflection
const STICK_DEADZONE = 0.2;

/**
 * Standard-mapping gamepad buttons (a Switch Pro controller over Bluetooth
 * reports this layout in Chrome). Index -> press, or a held button.
 */
const PAD_PRESSES: Partial<Record<number, Press>> = {
  1: 'use', // right face (Switch A)
  2: 'useKey', // left face (Switch Y)
  3: 'nextWeapon', // top face (Switch X)
  4: 'placeTrap', // L
  5: 'scanner', // R
  8: 'map', // minus
  9: 'craft', // plus
  12: 'slot1', // d-pad up: weapon 1, or recipe 1 in the crafting panel
  15: 'slot2', // d-pad right
  13: 'slot3', // d-pad down
  14: 'slot4', // d-pad left
  10: 'cancel', // left stick click
  11: 'disarm', // right stick click
  16: 'help', // home
};
const PAD_JUMP = 0; // bottom face (Switch B)
const PAD_FIRE = [7, 6]; // ZR, ZL

function deadzone(v: number): number {
  return Math.abs(v) < STICK_DEADZONE
    ? 0
    : (v - Math.sign(v) * STICK_DEADZONE) / (1 - STICK_DEADZONE);
}

export class InputController {
  readonly actions: Actions = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 };
  private keys = new Set<string>();
  private mouseFire = false;
  private presses: Press[] = [];
  private kb = { moveX: 0, moveZ: 0, buttons: 0 };
  private padWas: boolean[] = [];
  /** Name of the last controller that sent input, for the HUD. */
  gamepad: string | null = null;
  /** On-screen controls, on touch devices only. */
  readonly touch: TouchControls | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    if (TouchControls.wanted()) this.touch = new TouchControls((p) => this.presses.push(p));
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (!e.repeat) {
        if (e.code === 'KeyE') this.presses.push('use');
        if (e.code === 'KeyM') this.presses.push('map');
        if (e.code === 'KeyF') this.presses.push('useKey');
        if (e.code === 'KeyQ') this.presses.push('nextWeapon');
        if (e.code === 'KeyT') this.presses.push('placeTrap');
        if (e.code === 'KeyG') this.presses.push('scanner');
        if (e.code === 'KeyR') this.presses.push('disarm');
        if (e.code === 'Tab' || e.code === 'KeyI') this.presses.push('craft');
        if (e.code === 'KeyX' || e.code === 'Escape') this.presses.push('cancel');
        if (e.code === 'KeyH') this.presses.push('help');
        if (e.code === 'KeyK') this.presses.push('keys');
        const digit = /^Digit([1-9])$/.exec(e.code);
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
        if (!this.touch) void canvas.requestPointerLock?.();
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
      this.addPitch(-e.movementY * MOUSE_SENSITIVITY);
    });
  }

  /** Captures the mouse again (after a panel closes), so looking needs no extra click. */
  relock(): void {
    if (this.touch || document.pointerLockElement === this.canvas) return;
    const r = this.canvas.requestPointerLock?.() as unknown;
    if (r instanceof Promise) r.catch(() => {});
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Call once per frame. Applies turning, reads the gamepad, returns presses since the last call. */
  poll(dtSeconds: number): Press[] {
    const k = (c: string) => (this.keys.has(c) ? 1 : 0);
    let turn = (k('ArrowLeft') - k('ArrowRight')) * KEY_TURN_SPEED;
    let { moveX, moveZ, buttons } = this.kb;
    const touch = this.touch;
    if (touch) {
      if (touch.moveX || touch.moveZ) {
        moveX = touch.moveX;
        moveZ = touch.moveZ;
      }
      buttons |= touch.buttons;
      this.actions.yaw = wrapAngle(this.actions.yaw + touch.takeTurn());
      this.addPitch(touch.takeTilt());
    }
    const pad = this.readPad();
    if (pad) {
      const lx = deadzone(pad.axes[0] ?? 0);
      const ly = deadzone(pad.axes[1] ?? 0);
      const rx = deadzone(pad.axes[2] ?? 0);
      if (lx || ly) {
        moveX = lx;
        moveZ = -ly;
      }
      turn -= rx * STICK_TURN_SPEED;
      this.addPitch(-deadzone(pad.axes[3] ?? 0) * STICK_TURN_SPEED * 0.7 * dtSeconds);
      const down = (i: number) => {
        const b = pad.buttons[i];
        return !!b && (b.pressed || b.value > 0.5);
      };
      if (down(PAD_JUMP)) buttons |= BUTTON.jump;
      if (PAD_FIRE.some(down)) buttons |= BUTTON.fire;
      for (const [i, press] of Object.entries(PAD_PRESSES)) {
        const n = Number(i);
        const now = down(n);
        if (now && !this.padWas[n] && press) this.presses.push(press);
        this.padWas[n] = now;
      }
    }
    this.actions.moveX = moveX;
    this.actions.moveZ = moveZ;
    this.actions.buttons = buttons;
    if (turn) this.actions.yaw = wrapAngle(this.actions.yaw + turn * dtSeconds);
    const p = this.presses;
    this.presses = [];
    return p;
  }

  private addPitch(d: number): void {
    const max = TUNING.player.maxPitch;
    this.actions.pitch = clamp(this.actions.pitch + d, -max, max);
  }

  /** The first connected controller, if any. */
  private readPad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) {
      if (p?.connected) {
        this.gamepad = p.id;
        return p;
      }
    }
    this.gamepad = null;
    return null;
  }

  private update(): void {
    const k = (c: string) => (this.keys.has(c) ? 1 : 0);
    // Ctrl also fires, for trackpads and for tests without pointer lock.
    const fire = this.mouseFire || this.keys.has('ControlLeft') || this.keys.has('KeyJ');
    this.kb = {
      moveX: k('KeyD') - k('KeyA'),
      moveZ: k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'),
      buttons: (this.keys.has('Space') ? BUTTON.jump : 0) | (fire ? BUTTON.fire : 0),
    };
    this.actions.moveX = this.kb.moveX;
    this.actions.moveZ = this.kb.moveZ;
    this.actions.buttons = this.kb.buttons;
  }
}
