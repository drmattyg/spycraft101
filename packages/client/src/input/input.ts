import { wrapAngle } from '@spycraft/shared';

/** Device-independent player intent. Keyboard/mouse feed it now; gamepad and touch later. */
export interface Actions {
  moveX: number;
  moveZ: number;
  yaw: number;
  buttons: number;
}

const MOUSE_SENSITIVITY = 0.0025;

export class InputController {
  readonly actions: Actions = { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 };
  private keys = new Set<string>();

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      this.update();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      this.update();
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.update();
    });
    canvas.addEventListener('click', () => {
      if (document.pointerLockElement !== canvas) void canvas.requestPointerLock?.();
    });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas) return;
      this.actions.yaw = wrapAngle(this.actions.yaw - e.movementX * MOUSE_SENSITIVITY);
    });
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  private update(): void {
    const k = (c: string) => (this.keys.has(c) ? 1 : 0);
    this.actions.moveX = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft');
    this.actions.moveZ = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown');
  }
}
