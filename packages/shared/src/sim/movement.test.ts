import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import { aabb, BoxCollisionWorld } from '../world/collision.ts';
import {
  FLOOR_PITCH,
  buildingCollision,
  generateBuilding,
  roomAt,
  setDoorSolid,
} from '../world/building.ts';
import {
  BUTTON,
  newMover,
  sanitizeInput,
  stepMovement,
  type InputCommand,
  type MovementEnv,
  type MoverState,
} from './movement.ts';

const P = TUNING.player;
const HZ = TUNING.net.moveStepHz;

// A 10 x 10 box room with a crate in the middle.
const room = new BoxCollisionWorld([
  aabb(-1, -1, -1, 11, 0, 11), // floor
  aabb(-1, 0, -1, 11, 4, 0),
  aabb(-1, 0, 10, 11, 4, 11),
  aabb(-1, 0, 0, 0, 4, 10),
  aabb(10, 0, 0, 11, 4, 10),
  aabb(4.5, 0, 4.5, 5.5, 1, 5.5), // crate
]);
const env: MovementEnv = { collision: room, ladders: [{ volume: aabb(8, 0, 8, 10, 3, 10) }] };
const cmd = (c: Partial<InputCommand>): InputCommand => sanitizeInput({ seq: 1, ...c });

function run(state: MoverState, input: InputCommand, steps: number, e = env): MoverState {
  for (let i = 0; i < steps; i++) state = stepMovement(state, input, e);
  return state;
}

describe('stepMovement', () => {
  const start = newMover({ x: 2, y: 0, z: 2 }, 0);

  it('moves forward along -Z at walk speed when yaw is 0', () => {
    const s = run(newMover({ x: 2, y: 0, z: 8 }, 0), cmd({ moveZ: 1 }), HZ);
    expect(s.pos.x).toBeCloseTo(2);
    expect(s.pos.z).toBeCloseTo(8 - P.walkSpeed, 1);
    expect(s.pos.y).toBe(0);
    expect(s.grounded).toBe(true);
  });

  it('strafes right along +X when yaw is 0', () => {
    const s = run(start, cmd({ moveX: 1 }), 10);
    expect(s.pos.x).toBeGreaterThan(2);
    expect(s.pos.z).toBeCloseTo(2);
  });

  it('does not move faster diagonally', () => {
    const s = run(start, cmd({ moveX: 1, moveZ: 1 }), 10);
    expect(Math.hypot(s.pos.x - 2, s.pos.z - 2)).toBeCloseTo((P.walkSpeed * 10) / HZ, 5);
  });

  it('stops at walls and slides along them', () => {
    expect(run(start, cmd({ moveZ: 1 }), 600).pos.z).toBeCloseTo(P.radius, 4);
    const s = run(start, cmd({ moveZ: 1, moveX: 1 }), 60);
    expect(s.pos.z).toBeCloseTo(P.radius, 4);
    expect(s.pos.x).toBeGreaterThan(3);
  });

  it('jumps and lands', () => {
    let s = stepMovement(start, cmd({ buttons: BUTTON.jump }), env);
    expect(s.grounded).toBe(false);
    let peak = 0;
    for (let i = 0; i < HZ * 2; i++) {
      s = stepMovement(s, cmd({}), env);
      peak = Math.max(peak, s.pos.y);
    }
    const expected = (P.jumpSpeed * P.jumpSpeed) / (2 * P.gravity);
    expect(peak).toBeGreaterThan(expected * 0.85);
    expect(peak).toBeLessThan(expected * 1.1);
    expect(s.pos.y).toBe(0);
    expect(s.grounded).toBe(true);
  });

  it('can jump onto the crate but not walk through it', () => {
    const walk = run(newMover({ x: 5, y: 0, z: 8 }, 0), cmd({ moveZ: 1 }), 300);
    expect(walk.pos.z).toBeGreaterThanOrEqual(5.5 + P.radius - 1e-6);
    let s = newMover({ x: 5, y: 0, z: 6.2 }, 0);
    s = run(s, cmd({ moveZ: 1, buttons: BUTTON.jump }), 4);
    s = run(s, cmd({ moveZ: 0.5 }), 30);
    expect(s.pos.y).toBeCloseTo(1, 5);
  });

  it('climbs ladders with forward and slides down when idle', () => {
    // Facing +Z, into the wall the ladder is on.
    let s = run(newMover({ x: 9, y: 0, z: 9 }, Math.PI), cmd({ moveZ: 1, yaw: Math.PI }), HZ);
    expect(s.pos.y).toBeCloseTo(P.climbSpeed, 0);
    const top = s.pos.y;
    s = run(s, cmd({}), 30);
    expect(s.pos.y).toBeLessThan(top);
  });

  it('is deterministic', () => {
    const c = cmd({ moveX: 0.3, moveZ: 0.8, yaw: 1.1, buttons: BUTTON.jump });
    expect(run(start, c, 200)).toEqual(run(start, c, 200));
  });
});

describe('movement in a generated building', () => {
  const b = generateBuilding(42);
  const world = buildingCollision(b);
  const benv: MovementEnv = { collision: world, ladders: b.ladders };

  it('stands on the ground floor at spawn', () => {
    const s = run(newMover(b.spawns[0]!, 0), cmd({}), 30, benv);
    expect(s.pos.y).toBeCloseTo(0, 6);
    expect(s.grounded).toBe(true);
  });

  it('is blocked by a closed door and passes an open one', () => {
    const door = b.doors[0]!;
    const c = {
      x: (door.box.min.x + door.box.max.x) / 2,
      z: (door.box.min.z + door.box.max.z) / 2,
    };
    // Start 2 m before the door on side a, walk through it.
    const dir = door.along === 'x' ? { x: 0, z: 1 } : { x: 1, z: 0 };
    const startPos = { x: c.x - dir.x * 2, y: door.box.min.y, z: c.z - dir.z * 2 };
    const yaw = Math.atan2(-dir.x, -dir.z);
    const closed = run(newMover(startPos, yaw), cmd({ moveZ: 1, yaw }), HZ, benv);
    expect(roomAt(closed.pos)).toBe(door.a);
    setDoorSolid(world, door, true);
    const open = run(newMover(startPos, yaw), cmd({ moveZ: 1, yaw }), HZ, benv);
    expect(roomAt(open.pos)).toBe(door.b);
    setDoorSolid(world, door, false);
  });

  it('climbs a ladder to the floor above', () => {
    const l = b.ladders.find((x) => b.rooms[x.from]!.floor === 0)!;
    const v = l.volume;
    const foot = { x: (v.min.x + v.max.x) / 2, y: v.min.y, z: (v.min.z + v.max.z) / 2 };
    const r = b.rooms[l.to]!;
    const centre = {
      x: (r.bounds.min.x + r.bounds.max.x) / 2,
      z: (r.bounds.min.z + r.bounds.max.z) / 2,
    };
    // Face out into the corner the ladder stands in, and hold forward.
    const out = Math.atan2(-(foot.x - centre.x), -(foot.z - centre.z));
    let s = run(newMover(foot, out), cmd({ moveZ: 1, yaw: out }), HZ * 3, benv);
    expect(s.pos.y).toBeGreaterThan(FLOOR_PITCH);
    // Step off sideways toward the room centre onto the upper floor.
    const toCentre = {
      x: (r.bounds.min.x + r.bounds.max.x) / 2 - s.pos.x,
      z: (r.bounds.min.z + r.bounds.max.z) / 2 - s.pos.z,
    };
    const yaw = Math.atan2(-toCentre.x, -toCentre.z);
    s = run(s, cmd({ moveZ: 1, yaw }), HZ, benv);
    s = run(s, cmd({ yaw }), HZ, benv);
    expect(roomAt(s.pos)).toBe(l.to);
    expect(s.pos.y).toBeCloseTo(FLOOR_PITCH, 5);
  });
});

describe('sanitizeInput', () => {
  it('clamps and fixes bad numbers', () => {
    const c = sanitizeInput({ seq: 3.7, moveX: 50, moveZ: Number.NaN, yaw: Infinity, pitch: 2 });
    expect(c).toEqual({
      seq: 3,
      moveX: 1,
      moveZ: 0,
      yaw: 0,
      pitch: TUNING.player.maxPitch,
      buttons: 0,
    });
  });
});
