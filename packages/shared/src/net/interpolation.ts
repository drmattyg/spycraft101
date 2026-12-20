import type { Vec3 } from '../util/math.ts';
import { wrapAngle } from '../util/math.ts';

interface Sample {
  time: number;
  pos: Vec3;
  yaw: number;
}

/**
 * Buffers timestamped positions of a remote entity and returns where it was
 * at a requested (slightly past) time, so movement looks smooth between snapshots.
 */
export class InterpolationBuffer {
  private samples: Sample[] = [];

  constructor(private readonly maxSamples = 30) {}

  push(time: number, pos: Vec3, yaw: number): void {
    const last = this.samples[this.samples.length - 1];
    if (last && time <= last.time) return;
    this.samples.push({ time, pos: { ...pos }, yaw });
    if (this.samples.length > this.maxSamples) this.samples.shift();
  }

  clear(): void {
    this.samples = [];
  }

  get size(): number {
    return this.samples.length;
  }

  /** Position at `time`. Holds the first or last sample outside the buffered range. */
  sample(time: number): { pos: Vec3; yaw: number } | null {
    const s = this.samples;
    if (s.length === 0) return null;
    if (time <= s[0]!.time) return { pos: { ...s[0]!.pos }, yaw: s[0]!.yaw };
    for (let i = 1; i < s.length; i++) {
      const b = s[i]!;
      if (time <= b.time) {
        const a = s[i - 1]!;
        const t = (time - a.time) / (b.time - a.time);
        return {
          pos: {
            x: a.pos.x + (b.pos.x - a.pos.x) * t,
            y: a.pos.y + (b.pos.y - a.pos.y) * t,
            z: a.pos.z + (b.pos.z - a.pos.z) * t,
          },
          yaw: wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * t),
        };
      }
    }
    const last = s[s.length - 1]!;
    return { pos: { ...last.pos }, yaw: last.yaw };
  }
}
