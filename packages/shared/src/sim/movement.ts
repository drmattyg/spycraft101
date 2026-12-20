import { TUNING } from '../content/tuning.ts';
import { clamp, finiteOr, wrapAngle, type Vec3 } from '../util/math.ts';
import type { CollisionWorld } from '../world/collision.ts';

/** One fixed movement step's worth of player input. */
export interface InputCommand {
  /** Increasing per client; lets the server acknowledge inputs for prediction. */
  seq: number;
  /** Strafe, -1 (left) to 1 (right). */
  moveX: number;
  /** Forward, -1 (back) to 1 (forward). */
  moveZ: number;
  /** Radians. 0 faces -Z. */
  yaw: number;
  /** Always 0 for now; reserved for vertical aim. */
  pitch: number;
  /** Bit flags, see BUTTON. */
  buttons: number;
}

export const BUTTON = {
  jump: 1,
  fire: 2,
  interact: 4,
} as const;

export interface MoverState {
  pos: Vec3;
  yaw: number;
}

/** Cleans an input from the network so the sim never sees NaN or out-of-range values. */
export function sanitizeInput(raw: Partial<InputCommand>): InputCommand {
  return {
    seq: Math.max(0, Math.floor(finiteOr(raw.seq, 0))),
    moveX: clamp(finiteOr(raw.moveX, 0), -1, 1),
    moveZ: clamp(finiteOr(raw.moveZ, 0), -1, 1),
    yaw: wrapAngle(finiteOr(raw.yaw, 0)),
    pitch: 0,
    buttons: Math.floor(finiteOr(raw.buttons, 0)) & 0xff,
  };
}

/** Advances a mover by one fixed step. Pure; same result on client and server. */
export function stepMovement(
  state: MoverState,
  input: InputCommand,
  world: CollisionWorld,
): MoverState {
  const dt = 1 / TUNING.net.moveStepHz;
  let mx = input.moveX;
  let mz = input.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  const speed = TUNING.player.walkSpeed * dt;
  const delta = {
    x: (mx * cos - mz * sin) * speed,
    y: 0,
    z: (-mx * sin - mz * cos) * speed,
  };
  const pos = world.moveAndSlide(state.pos, delta, TUNING.player.radius, TUNING.player.height);
  return { pos, yaw: input.yaw };
}
