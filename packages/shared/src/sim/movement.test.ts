import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import { collisionWorldFor, createTestRoom } from '../world/room.ts';
import { sanitizeInput, stepMovement, type InputCommand, type MoverState } from './movement.ts';

const room = createTestRoom();
const world = collisionWorldFor(room);
const cmd = (c: Partial<InputCommand>): InputCommand => sanitizeInput({ seq: 1, ...c });

function run(state: MoverState, input: InputCommand, steps: number): MoverState {
  for (let i = 0; i < steps; i++) state = stepMovement(state, input, world);
  return state;
}

describe('stepMovement', () => {
  const start: MoverState = { pos: { x: 2, y: 0, z: 2 }, yaw: 0 };

  it('moves forward along -Z at walk speed when yaw is 0', () => {
    const s = run({ pos: { x: 2, y: 0, z: 6 }, yaw: 0 }, cmd({ moveZ: 1 }), TUNING.net.moveStepHz);
    expect(s.pos.x).toBeCloseTo(2);
    expect(s.pos.z).toBeCloseTo(6 - TUNING.player.walkSpeed, 1);
  });

  it('strafes right along +X when yaw is 0', () => {
    const s = run(start, cmd({ moveX: 1 }), 10);
    expect(s.pos.x).toBeGreaterThan(2);
    expect(s.pos.z).toBeCloseTo(2);
  });

  it('does not move faster diagonally', () => {
    const s = run(start, cmd({ moveX: 1, moveZ: 1 }), 10);
    const d = Math.hypot(s.pos.x - 2, s.pos.z - 2);
    expect(d).toBeCloseTo((TUNING.player.walkSpeed * 10) / TUNING.net.moveStepHz, 5);
  });

  it('stops at walls', () => {
    const s = run(start, cmd({ moveZ: 1 }), 600);
    expect(s.pos.z).toBeCloseTo(TUNING.player.radius, 5);
  });

  it('slides along a wall when moving diagonally into it', () => {
    const s = run(start, cmd({ moveZ: 1, moveX: 1 }), 60);
    expect(s.pos.z).toBeCloseTo(TUNING.player.radius, 5);
    expect(s.pos.x).toBeGreaterThan(3);
  });

  it('cannot walk through the crate', () => {
    const c = room.size / 2;
    const s = run({ pos: { x: c, y: 0, z: room.size - 1 }, yaw: 0 }, cmd({ moveZ: 1 }), 600);
    expect(s.pos.z).toBeGreaterThanOrEqual(c + 0.5 + TUNING.player.radius - 1e-9);
  });

  it('is deterministic', () => {
    const a = run(start, cmd({ moveX: 0.3, moveZ: 0.8, yaw: 1.1 }), 200);
    const b = run(start, cmd({ moveX: 0.3, moveZ: 0.8, yaw: 1.1 }), 200);
    expect(a).toEqual(b);
  });
});

describe('sanitizeInput', () => {
  it('clamps and fixes bad numbers', () => {
    const c = sanitizeInput({ seq: 3.7, moveX: 50, moveZ: Number.NaN, yaw: Infinity, pitch: 2 });
    expect(c).toEqual({ seq: 3, moveX: 1, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 });
  });
});
