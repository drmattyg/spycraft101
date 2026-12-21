import { TUNING } from '../content/tuning.ts';
import { clamp, finiteOr, wrapAngle, type Vec3 } from '../util/math.ts';
import { pointInAabb, type Aabb, type CollisionWorld } from '../world/collision.ts';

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
  /** Look up (+) or down (-), radians, clamped to TUNING.player.maxPitch. */
  pitch: number;
  /** Bit flags, see BUTTON. */
  buttons: number;
  /**
   * Server tick (fractional) the client was showing other players at, for lag
   * compensation when firing. Optional; defaults to "now".
   */
  viewTick?: number;
}

export const BUTTON = {
  jump: 1,
  fire: 2,
  interact: 4,
} as const;

export interface MoverState {
  pos: Vec3;
  yaw: number;
  /** Look up (+) or down (-). View and aim only; movement ignores it. */
  pitch: number;
  /** Vertical speed, m/s. */
  vy: number;
  grounded: boolean;
}

/** What movement needs to know about the world. */
export interface MovementEnv {
  collision: CollisionWorld;
  ladders: readonly { volume: Aabb }[];
}

export function newMover(pos: Vec3, yaw: number): MoverState {
  return { pos: { ...pos }, yaw, pitch: 0, vy: 0, grounded: true };
}

/** Cleans an input from the network so the sim never sees NaN or out-of-range values. */
export function sanitizeInput(raw: Partial<InputCommand>): InputCommand {
  return {
    seq: Math.max(0, Math.floor(finiteOr(raw.seq, 0))),
    moveX: clamp(finiteOr(raw.moveX, 0), -1, 1),
    moveZ: clamp(finiteOr(raw.moveZ, 0), -1, 1),
    yaw: wrapAngle(finiteOr(raw.yaw, 0)),
    pitch: clamp(finiteOr(raw.pitch, 0), -TUNING.player.maxPitch, TUNING.player.maxPitch),
    buttons: Math.floor(finiteOr(raw.buttons, 0)) & 0xff,
    ...(raw.viewTick !== undefined ? { viewTick: finiteOr(raw.viewTick, 0) } : {}),
  };
}

/** Unit view direction for a yaw and pitch. */
export function lookDir(yaw: number, pitch: number): Vec3 {
  const c = Math.cos(pitch);
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
}

/** Horizontal unit vector the player faces at this yaw. */
export function forwardOf(yaw: number): { x: number; z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

/** Advances a mover by one fixed step. Pure; same result on client and server. */
export function stepMovement(state: MoverState, input: InputCommand, env: MovementEnv): MoverState {
  const P = TUNING.player;
  const dt = 1 / TUNING.net.moveStepHz;
  let mx = input.moveX;
  let mz = input.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  // Ladder check uses a point just above the feet so you can stand at the bottom of one.
  const probe = { x: state.pos.x, y: state.pos.y + 0.05, z: state.pos.z };
  const onLadder = env.ladders.some((l) => pointInAabb(probe, l.volume));

  let vy = state.vy;
  let scale = 1;
  if (onLadder) {
    vy = mz > 0 ? P.climbSpeed * mz : mz < 0 ? P.climbSpeed * mz : -P.ladderSlideSpeed;
    scale = P.ladderMoveScale;
  } else if (state.grounded && input.buttons & BUTTON.jump) {
    vy = P.jumpSpeed;
  } else {
    vy -= P.gravity * dt;
  }

  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  const speed = P.walkSpeed * dt * scale;
  const delta = {
    x: (mx * cos - mz * sin) * speed,
    y: vy * dt,
    z: (-mx * sin - mz * cos) * speed,
  };
  const r = env.collision.moveAndSlide(state.pos, delta, P.radius, P.height);
  if (r.grounded || r.hitCeiling) vy = 0;
  return { pos: r.pos, yaw: input.yaw, pitch: input.pitch, vy, grounded: r.grounded };
}
