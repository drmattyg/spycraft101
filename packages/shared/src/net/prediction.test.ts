import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import { buildingCollision, generateBuilding } from '../world/building.ts';
import {
  newMover,
  sanitizeInput,
  stepMovement,
  type InputCommand,
  type MovementEnv,
} from '../sim/movement.ts';
import { InterpolationBuffer } from './interpolation.ts';
import { Predictor } from './prediction.ts';

const b = generateBuilding(7);
const env = (): MovementEnv => ({ collision: buildingCollision(b), ladders: b.ladders });

describe('Predictor', () => {
  it('matches the server exactly at 150 ms latency, with no corrections', () => {
    const clientEnv = env();
    const serverEnv = env();
    const start = newMover(b.spawns[0]!, 0);
    const predictor = new Predictor(start, clientEnv);
    let server = start;
    const latencySteps = Math.round(0.15 * TUNING.net.moveStepHz);
    const inFlight: { arrive: number; cmd: InputCommand }[] = [];
    const snaps: { arrive: number; state: typeof server; ack: number }[] = [];
    let maxCorrection = 0;
    for (let t = 0; t < 600; t++) {
      // A wandering path with jumps.
      const cmd = sanitizeInput({
        seq: t + 1,
        moveZ: 1,
        moveX: Math.sin(t / 40),
        yaw: Math.sin(t / 90) * 2,
        buttons: t % 97 === 0 ? 1 : 0,
      });
      predictor.apply(cmd);
      inFlight.push({ arrive: t + latencySteps, cmd });
      while (inFlight[0] && inFlight[0].arrive <= t) {
        const c = inFlight.shift()!.cmd;
        server = stepMovement(server, c, serverEnv);
        if (c.seq % 3 === 0) snaps.push({ arrive: t + latencySteps, state: server, ack: c.seq });
      }
      while (snaps[0] && snaps[0].arrive <= t) {
        const s = snaps.shift()!;
        predictor.reconcile(s.state, s.ack);
        maxCorrection = Math.max(maxCorrection, predictor.lastCorrection);
      }
    }
    expect(maxCorrection).toBeLessThan(1e-9);
    expect(predictor.pendingCount).toBeLessThan(latencySteps * 2 + 4);
  });

  it('snaps to the server when the server disagrees', () => {
    const predictor = new Predictor(newMover(b.spawns[0]!, 0), env());
    predictor.apply(sanitizeInput({ seq: 1, moveZ: 1 }));
    const moved = { ...newMover(b.spawns[0]!, 0), pos: { ...b.spawns[0]!, x: b.spawns[0]!.x + 1 } };
    predictor.reconcile(moved, 1);
    expect(predictor.state.pos.x).toBeCloseTo(moved.pos.x);
    expect(predictor.lastCorrection).toBeGreaterThan(0.5);
  });
});

describe('InterpolationBuffer', () => {
  it('interpolates between samples and clamps outside', () => {
    const buf = new InterpolationBuffer();
    buf.push(1, { x: 0, y: 0, z: 0 }, 0);
    buf.push(2, { x: 10, y: 0, z: 0 }, 1);
    expect(buf.sample(1.5)!.pos.x).toBeCloseTo(5);
    expect(buf.sample(1.5)!.yaw).toBeCloseTo(0.5);
    expect(buf.sample(0)!.pos.x).toBe(0);
    expect(buf.sample(3)!.pos.x).toBe(10);
  });

  it('turns the short way round', () => {
    const buf = new InterpolationBuffer();
    buf.push(0, { x: 0, y: 0, z: 0 }, 3);
    buf.push(1, { x: 0, y: 0, z: 0 }, -3);
    expect(Math.abs(buf.sample(0.5)!.yaw)).toBeGreaterThan(3);
  });

  it('ignores out-of-order samples', () => {
    const buf = new InterpolationBuffer();
    buf.push(2, { x: 2, y: 0, z: 0 }, 0);
    buf.push(1, { x: 1, y: 0, z: 0 }, 0);
    expect(buf.size).toBe(1);
  });
});
