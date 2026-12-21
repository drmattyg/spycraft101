import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import type { DoorInfo, FurnitureInfo } from '../world/building.ts';
import { MatchSim, ringAngle, type PickRing } from './match-sim.ts';
import type { Vec3 } from '../util/math.ts';

function sim(itemSeed = 99): MatchSim {
  const s = new MatchSim(1234, itemSeed);
  s.addPlayer('a', 'walther');
  s.addPlayer('b', 'ginger');
  return s;
}

function place(s: MatchSim, id: string, pos: Vec3, lookAt: Vec3): void {
  const p = s.players.get(id)!;
  const yaw = Math.atan2(-(lookAt.x - pos.x), -(lookAt.z - pos.z));
  p.state = { ...p.state, pos: { ...pos }, yaw, pitch: 0 };
}

function atDoor(s: MatchSim, id: string, d: DoorInfo): void {
  const c = {
    x: (d.box.min.x + d.box.max.x) / 2,
    y: d.box.min.y,
    z: (d.box.min.z + d.box.max.z) / 2,
  };
  const room = s.building.rooms[d.a]!.bounds;
  const rc = { x: (room.min.x + room.max.x) / 2, z: (room.min.z + room.max.z) / 2 };
  const dir =
    d.along === 'x' ? { x: 0, z: Math.sign(rc.z - c.z) } : { x: Math.sign(rc.x - c.x), z: 0 };
  place(s, id, { x: c.x + dir.x, y: c.y, z: c.z + dir.z }, c);
}

function atFurniture(s: MatchSim, id: string, f: FurnitureInfo): void {
  const c = {
    x: (f.box.min.x + f.box.max.x) / 2,
    y: f.box.min.y,
    z: (f.box.min.z + f.box.max.z) / 2,
  };
  const fwd = { x: -Math.sin(f.facing), z: -Math.cos(f.facing) };
  const depth = Math.max(f.box.max.x - f.box.min.x, f.box.max.z - f.box.min.z) / 2;
  const y = s.building.rooms[f.room]!.bounds.min.y;
  place(s, id, { x: c.x + fwd.x * (depth + 0.8), y, z: c.z + fwd.z * (depth + 0.8) }, { ...c, y });
}

/** A locked door with nobody's key in it, and a player standing at it. */
function lockedDoor(level = TUNING.items.keyLockLevel): { s: MatchSim; door: DoorInfo } {
  const s = sim();
  const door = s.building.doors[0]!;
  const d = s.doors[door.id]!;
  d.open = false;
  d.locked = true;
  d.lockLevel = level;
  atDoor(s, 'a', door);
  return { s, door };
}

/** First time at or after `from` when the ring's notch sits exactly at the pin. */
function notchTime(r: PickRing, from: number): number {
  const twoPi = Math.PI * 2;
  // phase + speed * t = k * 2PI
  const a = -r.phase / r.speed;
  const period = twoPi / Math.abs(r.speed);
  const k = Math.ceil((from - a) / period);
  return a + k * period;
}

function elapsed(s: MatchSim, id: string): number {
  const b = s.players.get(id)!.busy!;
  return (s.tick - b.startTick) / TUNING.net.tickHz;
}

/** Steps the sim to time t (by the picker's clock) and presses. */
function pressAt(s: MatchSim, id: string, t: number): void {
  while (elapsed(s, id) < t) s.step();
  s.pickPress(id, t);
}

/** Picks every ring with perfect timing. */
function pickAll(s: MatchSim, id: string): void {
  const pick = s.players.get(id)!.busy!.pick!;
  let t = elapsed(s, id);
  const rings = pick.rings.length;
  for (let i = 0; i < rings; i++) {
    t = notchTime(pick.rings[i]!, t + 0.01);
    pressAt(s, id, t);
  }
}

describe('lockpicking', () => {
  it('with a lockpick, E on a locked door starts picking with level + extra rings', () => {
    const { s } = lockedDoor(2);
    s.giveItem('a', { kind: 'lockpick', uses: 4 });
    s.use('a');
    const b = s.players.get('a')!.busy!;
    expect(b.kind).toBe('pick');
    expect(b.pick!.rings).toHaveLength(2 + TUNING.lockpick.extraRings);
    // The client sees the rings it must time.
    const snap = s.snapshotFor('a')!;
    expect(snap.busy?.pick?.rings).toHaveLength(b.pick!.rings.length);
  });

  it('perfect timing opens the lock and uses up one lockpick use', () => {
    const { s, door } = lockedDoor();
    s.giveItem('a', { kind: 'lockpick', uses: 4 });
    s.use('a');
    pickAll(s, 'a');
    expect(s.doors[door.id]!.locked).toBe(false);
    expect(s.doors[door.id]!.broken).toBe(false);
    expect(s.players.get('a')!.busy).toBeNull();
    expect(s.players.get('a')!.inventory[0]!.uses).toBe(3);
  });

  it('a mistimed press resets to the first ring', () => {
    const { s } = lockedDoor();
    s.giveItem('a', { kind: 'lockpick', uses: 4 });
    s.use('a');
    const pick = s.players.get('a')!.busy!.pick!;
    const t1 = notchTime(pick.rings[0]!, 0.01);
    pressAt(s, 'a', t1);
    expect(pick.done).toBe(1);
    // Press when ring 2's notch is opposite the pin.
    const r2 = pick.rings[1]!;
    const bad = notchTime(r2, t1 + 0.01) + Math.PI / Math.abs(r2.speed);
    expect(Math.abs(ringAngle(r2, bad))).toBeGreaterThan(TUNING.lockpick.notchWidth);
    pressAt(s, 'a', bad);
    expect(pick.done).toBe(0);
    expect(s.players.get('a')!.busy?.kind).toBe('pick');
  });

  it('ignores presses from the future or out of order', () => {
    const { s } = lockedDoor();
    s.giveItem('a', { kind: 'lockpick', uses: 4 });
    s.use('a');
    const pick = s.players.get('a')!.busy!.pick!;
    const t1 = notchTime(pick.rings[0]!, 2);
    // Claimed time is well ahead of the server clock: ignored.
    s.pickPress('a', t1);
    expect(pick.done).toBe(0);
    expect(pick.lastT).toBe(0);
    pressAt(s, 'a', t1);
    expect(pick.done).toBe(1);
    // A press dated before the last one is ignored.
    s.pickPress('a', t1 - 1);
    expect(pick.done).toBe(1);
  });

  it('the lockpick breaks after its last use', () => {
    const { s } = lockedDoor();
    s.giveItem('a', { kind: 'lockpick', uses: 1 });
    s.use('a');
    pickAll(s, 'a');
    expect(s.players.get('a')!.inventory).toEqual([]);
  });

  it('gives up when time runs out, and cancel stops picking', () => {
    const { s, door } = lockedDoor();
    s.giveItem('a', { kind: 'lockpick', uses: 4 });
    s.use('a');
    for (let i = 0; i < TUNING.lockpick.timeLimit * TUNING.net.tickHz + 2; i++) s.step();
    expect(s.players.get('a')!.busy).toBeNull();
    expect(s.doors[door.id]!.locked).toBe(true);
    s.use('a');
    expect(s.players.get('a')!.busy?.kind).toBe('pick');
    s.cancelBusy('a');
    expect(s.players.get('a')!.busy).toBeNull();
    expect(s.players.get('a')!.inventory[0]!.uses).toBe(4);
  });

  it('without a lockpick, E and F both kick a locked door', () => {
    const { s } = lockedDoor();
    s.use('a');
    expect(s.players.get('a')!.busy?.kind).toBe('kick');
    const { s: s2 } = lockedDoor();
    s2.useKey('a');
    expect(s2.players.get('a')!.busy?.kind).toBe('kick');
  });

  it('a wall safe needs a lockpick, and picking it opens it', () => {
    // Find a seed with a stocked safe.
    for (let seed = 1; seed < 200; seed++) {
      const s = sim(seed);
      const entry = [...s.containers].find(([id]) => s.building.furniture[id]!.kind === 'painting');
      if (!entry) continue;
      const [fid, items] = entry;
      const f = s.building.furniture[fid]!;
      atFurniture(s, 'a', f);
      s.use('a');
      expect(s.players.get('a')!.busy).toBeNull();
      s.giveItem('a', { kind: 'lockpick', uses: 4 });
      s.use('a');
      expect(s.players.get('a')!.busy?.kind).toBe('pick');
      expect(s.players.get('a')!.busy!.pick!.rings).toHaveLength(
        TUNING.items.safeLockLevel + TUNING.lockpick.extraRings,
      );
      const ids = items.map((i) => i.id);
      pickAll(s, 'a');
      // The safe swings open; each E takes one thing out.
      expect(s.opened.has(fid)).toBe(true);
      for (let n = 0; n < ids.length; n++) s.use('a');
      const inv = s.players.get('a')!.inventory.map((i) => i.id);
      for (const id of ids) expect(inv).toContain(id);
      return;
    }
    throw new Error('no seed with a stocked safe');
  });

  it('never hides a lockpick in a safe', () => {
    for (let seed = 1; seed < 100; seed++) {
      const s = sim(seed);
      for (const [fid, items] of s.containers) {
        if (s.building.furniture[fid]!.kind !== 'painting') continue;
        expect(items.some((i) => i.kind === 'lockpick')).toBe(false);
      }
    }
  });
});
