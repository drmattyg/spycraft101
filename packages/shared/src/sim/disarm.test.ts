import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import { trapDamage } from '../content/traps.ts';
import { makeItem } from './items.ts';
import type { DoorInfo, FurnitureInfo } from '../world/building.ts';
import type { Aabb } from '../world/collision.ts';
import type { Vec3 } from '../util/math.ts';
import { MatchSim, type PickRing } from './match-sim.ts';
import type { ItemKind } from '../content/items.ts';

const centre = (b: Aabb): Vec3 => ({
  x: (b.min.x + b.max.x) / 2,
  y: b.min.y,
  z: (b.min.z + b.max.z) / 2,
});

function put(s: MatchSim, id: string, pos: Vec3, lookAt: Vec3, pitch = 0): void {
  const p = s.players.get(id)!;
  const yaw = Math.atan2(-(lookAt.x - pos.x), -(lookAt.z - pos.z));
  p.state = { ...p.state, pos, yaw, pitch, vy: 0, grounded: true };
  p.history = [{ tick: s.tick, pos }];
}

function give(s: MatchSim, id: string, ...kinds: ItemKind[]): void {
  for (const k of kinds) s.giveItem(id, makeItem(0, k));
}

/** A ground-floor room with a rug, a door and another piece of furniture. */
function setup() {
  const s = new MatchSim(4242, 7);
  s.addPlayer('a', 'walther');
  s.addPlayer('b', 'ginger');
  s.floorItems = [];
  for (const p of s.players.values()) p.inventory = [];
  const b = s.building;
  for (let i = 0; i < b.rooms.length; i++) {
    const room = b.rooms[i]!;
    const rug = b.furniture.find((f) => f.room === i && f.kind === 'rug');
    const mount = b.furniture.find(
      (f) => f.room === i && f.kind !== 'rug' && f.kind !== 'painting',
    );
    const door = b.doors.find((d) => d.a === i || d.b === i);
    if (rug && mount && door) return { s, room, rug, mount, door };
  }
  throw new Error('no suitable room');
}

function byDoor(door: DoorInfo, roomBounds: Aabb): Vec3 {
  const c = centre(door.box);
  const rc = centre(roomBounds);
  const n =
    door.along === 'x' ? { x: 0, z: Math.sign(rc.z - c.z) } : { x: Math.sign(rc.x - c.x), z: 0 };
  return { x: c.x + n.x, y: roomBounds.min.y, z: c.z + n.z };
}

/** Stands just off the rug, toward the room centre, looking down at its middle. */
function lookAtRug(s: MatchSim, id: string, rug: FurnitureInfo, roomBounds: Aabb): void {
  const c = centre(rug.box);
  const rc = centre(roomBounds);
  const len = Math.hypot(rc.x - c.x, rc.z - c.z) || 1;
  const dx = (rc.x - c.x) / len;
  const dz = (rc.z - c.z) / len;
  let d = 0;
  while (
    c.x + dx * d >= rug.box.min.x - 0.5 &&
    c.x + dx * d <= rug.box.max.x + 0.5 &&
    c.z + dz * d >= rug.box.min.z - 0.5 &&
    c.z + dz * d <= rug.box.max.z + 0.5
  )
    d += 0.05;
  const pos = { x: c.x + dx * d, y: roomBounds.min.y, z: c.z + dz * d };
  put(s, id, pos, c, -Math.atan(TUNING.player.eyeHeight / d));
}

function notchTime(r: PickRing, from: number): number {
  const a = -r.phase / r.speed;
  const period = (Math.PI * 2) / Math.abs(r.speed);
  return a + Math.ceil((from - a) / period) * period;
}

function elapsed(s: MatchSim, id: string): number {
  const b = s.players.get(id)!.busy!;
  return (s.tick - b.startTick) / TUNING.net.tickHz;
}

/** Sets every ring with perfect timing, or misses on ring `missAt`. */
function play(s: MatchSim, id: string, missAt = -1): void {
  const pick = s.players.get(id)!.busy!.pick!;
  let t = elapsed(s, id);
  for (let i = 0; i < pick.rings.length; i++) {
    const r = pick.rings[i]!;
    t = notchTime(r, t + 0.01);
    if (i === missAt) t += Math.PI / Math.abs(r.speed);
    while (elapsed(s, id) < t) s.step();
    s.pickPress(id, t);
    if (i === missAt) return;
  }
}

const extra = () => ({ pos: null, normal: null, fuseTick: null, near: new Set<string>() });

/** A level 2 anvil over the door. */
function doorGun(s: MatchSim, door: DoorInfo): void {
  s.traps.push({
    id: 900,
    kind: 'anvilTrap',
    level: 2,
    owner: 'b',
    door,
    furniture: null,
    ...extra(),
  });
}

function snap(s: MatchSim, rug: FurnitureInfo): void {
  s.traps.push({
    id: 901,
    kind: 'bearTrap',
    level: 1,
    owner: 'b',
    door: null,
    furniture: rug,
    ...extra(),
  });
}

const messages = (s: MatchSim, id: string) =>
  s
    .snapshotFor(id)!
    .events.filter((e) => e.t === 'message')
    .map((e) => (e as { text: string }).text);

describe('disarming', () => {
  it('needs snippers', () => {
    const { s, door, room } = setup();
    put(s, 'a', byDoor(door, room.bounds), centre(door.box));
    s.disarm('a');
    expect(s.players.get('a')!.busy).toBeNull();
    expect(messages(s, 'a')).toContain('You have no snippers.');
  });

  it('clears an anvil and hands you the trap; a snippers use is spent', () => {
    const { s, door, room } = setup();
    doorGun(s, door);
    give(s, 'a', 'snippers');
    put(s, 'a', byDoor(door, room.bounds), centre(door.box));
    s.disarm('a');
    const b = s.players.get('a')!.busy!;
    expect(b.kind).toBe('disarm');
    expect(b.pick!.rings).toHaveLength(TUNING.traps.disarmLevel + TUNING.lockpick.extraRings);
    play(s, 'a');
    expect(s.traps).toEqual([]);
    const inv = s.players.get('a')!.inventory;
    expect(inv.map((i) => i.kind).sort()).toEqual(['anvilTrap', 'snippers']);
    expect(inv.find((i) => i.kind === 'anvilTrap')!.level).toBe(2);
    expect(inv.find((i) => i.kind === 'snippers')!.uses).toBe(2);
    // Opening the door now is safe.
    s.use('a');
    expect(s.players.get('a')!.hp).toBe(TUNING.combat.maxHp);
  });

  it('one miss drops the anvil', () => {
    const { s, door, room } = setup();
    doorGun(s, door);
    give(s, 'a', 'snippers');
    put(s, 'a', byDoor(door, room.bounds), centre(door.box));
    s.disarm('a');
    play(s, 'a', 1);
    expect(s.traps).toEqual([]);
    expect(s.players.get('a')!.busy).toBeNull();
    expect(messages(s, 'b')).toContain('Your anvil trap (level 2) went off.');
  });

  it('looking down at a rug works on the bear trap under it; a miss snaps you', () => {
    const { s, rug, room, door } = setup();
    snap(s, rug);
    doorGun(s, door);
    give(s, 'a', 'snippers', 'snippers');
    lookAtRug(s, 'a', rug, room.bounds);
    s.disarm('a');
    expect(s.players.get('a')!.busy?.furniture?.id).toBe(rug.id);
    play(s, 'a', 0);
    const a = s.players.get('a')!;
    expect(a.hp).toBe(TUNING.combat.maxHp - trapDamage('bearTrap', 1));
    expect(a.snaredUntil).toBeGreaterThan(s.tick);
    // The door gun is untouched.
    expect(s.traps.map((t) => t.kind)).toEqual(['anvilTrap']);
  });

  it('checking where there is no trap tells you so and still spends a use', () => {
    const { s, door, room } = setup();
    give(s, 'a', 'snippers');
    put(s, 'a', byDoor(door, room.bounds), centre(door.box));
    s.disarm('a');
    play(s, 'a');
    expect(messages(s, 'a')).toContain('You check it carefully. There was no trap.');
    expect(s.players.get('a')!.inventory[0]!.uses).toBe(2);
  });

  it('with a full bag the trap is destroyed instead', () => {
    const { s, door, room } = setup();
    doorGun(s, door);
    give(s, 'a', 'snippers');
    while (s.players.get('a')!.inventory.length < TUNING.items.bagSize) give(s, 'a', 'trapUpgrade');
    put(s, 'a', byDoor(door, room.bounds), centre(door.box));
    s.disarm('a');
    play(s, 'a');
    expect(s.traps).toEqual([]);
    expect(s.players.get('a')!.inventory.some((i) => i.kind === 'anvilTrap')).toBe(false);
  });
});
