import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import { WEAPONS } from '../content/weapons.ts';
import { makeItem } from './items.ts';
import { roomIndex, type DoorInfo, type FurnitureInfo } from '../world/building.ts';
import type { Aabb } from '../world/collision.ts';
import type { Vec3 } from '../util/math.ts';
import { MatchSim } from './match-sim.ts';
import { BUTTON, sanitizeInput } from './movement.ts';
import type { ItemKind } from '../content/items.ts';

const centre = (b: Aabb): Vec3 => ({
  x: (b.min.x + b.max.x) / 2,
  y: b.min.y,
  z: (b.min.z + b.max.z) / 2,
});

function put(s: MatchSim, id: string, pos: Vec3, lookAt?: Vec3): void {
  const p = s.players.get(id)!;
  const yaw = lookAt ? Math.atan2(-(lookAt.x - pos.x), -(lookAt.z - pos.z)) : p.state.yaw;
  p.state = { ...p.state, pos, yaw, vy: 0, grounded: true };
  p.history = [{ tick: s.tick, pos }];
}

function give(s: MatchSim, id: string, ...kinds: ItemKind[]): void {
  for (const k of kinds) s.giveItem(id, makeItem(0, k));
}

function steps(s: MatchSim, seconds: number): void {
  for (let i = 0; i < seconds * TUNING.net.tickHz; i++) s.step();
}

/** A ground-floor room with a rug, a door and another piece of furniture. */
function setup() {
  const s = new MatchSim(4242, 7);
  s.addPlayer('a', 'walther');
  s.addPlayer('b', 'ginger');
  s.floorItems = [];
  for (const p of s.players.values()) p.inventory = [];
  const b = s.building;
  for (let i = 0; i < 9; i++) {
    const room = b.rooms[i]!;
    const rug = b.furniture.find((f) => f.room === i && f.kind === 'rug');
    const mount = b.furniture.find((f) => f.room === i && f.kind !== 'rug');
    const door = b.doors.find((d) => (d.a === i || d.b === i) && room.floor === 0);
    if (rug && mount && door) return { s, room, rug, mount, door };
  }
  throw new Error('no suitable room');
}

/** A point in the room just in front of a piece of furniture. */
function inFrontOf(f: FurnitureInfo, roomBounds: Aabb): Vec3 {
  const c = centre(f.box);
  const rc = centre(roomBounds);
  const len = Math.hypot(rc.x - c.x, rc.z - c.z);
  const dx = (rc.x - c.x) / len;
  const dz = (rc.z - c.z) / len;
  let d = 0;
  while (
    c.x + dx * d >= f.box.min.x - 0.4 &&
    c.x + dx * d <= f.box.max.x + 0.4 &&
    c.z + dz * d >= f.box.min.z - 0.4 &&
    c.z + dz * d <= f.box.max.z + 0.4
  )
    d += 0.05;
  return { x: c.x + dx * d, y: roomBounds.min.y, z: c.z + dz * d };
}

/** A point 1 m from the door, on the side of the given room. */
function byDoor(door: DoorInfo, roomBounds: Aabb, dist = 1): Vec3 {
  const c = centre(door.box);
  const rc = centre(roomBounds);
  const n =
    door.along === 'x' ? { x: 0, z: Math.sign(rc.z - c.z) } : { x: Math.sign(rc.x - c.x), z: 0 };
  return { x: c.x + n.x * dist, y: roomBounds.min.y, z: c.z + n.z * dist };
}

function trapItemId(s: MatchSim, id: string): number {
  return s.players.get(id)!.inventory.find((i) => i.kind.endsWith('Trap'))!.id;
}

describe('crafting', () => {
  it('turns components into a trap and refuses without them', () => {
    const { s } = setup();
    s.craft('a', 'doorGun');
    expect(s.players.get('a')!.inventory).toEqual([]);
    give(s, 'a', 'string', 'revolver', 'springSnap');
    s.craft('a', 'doorGun');
    s.craft('a', 'snap');
    const kinds = s.players
      .get('a')!
      .inventory.map((i) => i.kind)
      .sort();
    expect(kinds).toEqual(['doorGunTrap', 'snapTrap']);
  });

  it('unequips a revolver used up by crafting', () => {
    const { s } = setup();
    give(s, 'a', 'string', 'revolver');
    const a = s.players.get('a')!;
    s.equip('a', a.inventory.find((i) => i.kind === 'revolver')!.id);
    s.craft('a', 'doorGun');
    expect(a.equipped).toBeNull();
  });
});

describe('snap trap', () => {
  function armed() {
    const ctx = setup();
    const { s, rug, room } = ctx;
    give(s, 'a', 'snapTrap');
    put(s, 'a', centre(rug.box));
    put(s, 'b', inFrontOf(ctx.mount, room.bounds));
    s.placeTrap('a', trapItemId(s, 'a'));
    expect(s.players.get('a')!.busy?.kind).toBe('arm');
    steps(s, TUNING.traps.armTime + 0.1);
    expect(s.traps).toHaveLength(1);
    return ctx;
  }

  it('arms without going off under the player who set it', () => {
    const { s } = armed();
    steps(s, 0.5);
    expect(s.players.get('a')!.hp).toBe(TUNING.combat.maxHp);
    expect(s.traps).toHaveLength(1);
  });

  it('hurts and snares whoever steps on it, and holds them still', () => {
    const { s, rug } = armed();
    put(s, 'a', { ...centre(rug.box), x: rug.box.max.x + 3 });
    put(s, 'b', centre(rug.box));
    s.step();
    const b = s.players.get('b')!;
    expect(b.hp).toBe(TUNING.combat.maxHp - 30);
    expect(s.snapshotFor('b')!.me.snared).toBeGreaterThan(1.5);
    const before = { ...b.state.pos };
    s.applyInput('b', sanitizeInput({ seq: 1, moveZ: 1, yaw: 0, buttons: BUTTON.jump }));
    expect(b.state.pos).toEqual(before);
    expect(s.traps).toHaveLength(0);
  });

  it('does not spare its owner once they step off and back on', () => {
    const { s, rug } = armed();
    put(s, 'a', { ...centre(rug.box), x: rug.box.max.x + 3 });
    s.step();
    put(s, 'a', centre(rug.box));
    s.step();
    expect(s.players.get('a')!.hp).toBe(TUNING.combat.maxHp - 30);
  });

  it('is not set off by jumping over it', () => {
    const { s, rug } = armed();
    put(s, 'b', { ...centre(rug.box), y: rug.box.min.y + 0.6 });
    s.players.get('b')!.state.grounded = false;
    s.step();
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp);
  });

  it('is not armed if you move while arming', () => {
    const { s, rug } = setup();
    give(s, 'a', 'snapTrap');
    put(s, 'a', centre(rug.box));
    s.placeTrap('a', trapItemId(s, 'a'));
    steps(s, 1);
    put(s, 'a', { ...centre(rug.box), x: centre(rug.box).x + 2 });
    steps(s, TUNING.traps.armTime);
    expect(s.traps).toHaveLength(0);
    expect(s.players.get('a')!.inventory.map((i) => i.kind)).toEqual(['snapTrap']);
  });
});

describe('door gun', () => {
  function rig() {
    const ctx = setup();
    const { s, room, door, mount } = ctx;
    if (s.doors[door.id]!.open) s.setDoorOpen(door, false);
    s.doors[door.id]!.locked = false;
    give(s, 'a', 'doorGunTrap');
    const id = trapItemId(s, 'a');
    put(s, 'a', byDoor(door, room.bounds), centre(door.box));
    s.placeTrap('a', id);
    expect(s.snapshotFor('a')!.me.placing?.door).toBe(door.id);
    const at = inFrontOf(mount, room.bounds);
    put(s, 'a', at, centre(mount.box));
    s.placeTrap('a', id);
    expect(s.players.get('a')!.busy?.kind).toBe('arm');
    steps(s, TUNING.traps.armTime + 0.1);
    expect(s.traps).toHaveLength(1);
    expect(s.snapshotFor('a')!.me.placing).toBeNull();
    // A waits in a corner out of the line of fire.
    put(s, 'a', { x: room.bounds.min.x + 0.5, y: room.bounds.min.y, z: room.bounds.min.z + 0.5 });
    return ctx;
  }

  /** B on the far side of the door, in line with the gun, facing the door. */
  function bInLine(ctx: ReturnType<typeof setup>): void {
    const { s, mount, door } = ctx;
    const m = centre(mount.box);
    const d = centre(door.box);
    const len = Math.hypot(d.x - m.x, d.z - m.z);
    const pos = { x: d.x + ((d.x - m.x) / len) * 0.9, y: d.y, z: d.z + ((d.z - m.z) / len) * 0.9 };
    put(s, 'b', pos, d);
  }

  it('fires through the doorway when the door is opened', () => {
    const ctx = rig();
    bInLine(ctx);
    ctx.s.use('b');
    expect(ctx.s.doors[ctx.door.id]!.open).toBe(true);
    expect(ctx.s.players.get('b')!.hp).toBe(TUNING.combat.maxHp - WEAPONS.revolver.damage);
    expect(ctx.s.traps).toHaveLength(0);
  });

  it('fires when the door is kicked down', () => {
    const ctx = rig();
    const { s, door } = ctx;
    s.doors[door.id]!.locked = true;
    bInLine(ctx);
    for (let i = 0; i < 40 && !s.doors[door.id]!.broken; i++) {
      s.use('b');
      steps(s, TUNING.items.kickTime + 0.1);
    }
    expect(s.doors[door.id]!.broken).toBe(true);
    expect(s.players.get('b')!.hp).toBeLessThan(TUNING.combat.maxHp);
  });

  it('cannot be rigged on an open door', () => {
    const { s, room, door } = setup();
    s.doors[door.id]!.locked = false;
    s.setDoorOpen(door, true);
    give(s, 'a', 'doorGunTrap');
    put(s, 'a', byDoor(door, room.bounds), centre(door.box));
    s.placeTrap('a', trapItemId(s, 'a'));
    expect(s.snapshotFor('a')!.me.placing).toBeNull();
  });
});

describe('hidden traps and the scanner', () => {
  it('only the owner sees a trap until a scanner reveals it, for a while', () => {
    const { s, rug, room, mount } = setup();
    give(s, 'a', 'snapTrap');
    put(s, 'a', centre(rug.box));
    put(s, 'b', inFrontOf(mount, room.bounds));
    s.placeTrap('a', trapItemId(s, 'a'));
    steps(s, TUNING.traps.armTime + 0.1);
    expect(s.snapshotFor('a')!.traps).toHaveLength(1);
    expect(s.snapshotFor('a')!.traps[0]!.mine).toBe(true);
    expect(s.snapshotFor('b')!.traps).toEqual([]);
    give(s, 'b', 'scanner');
    s.useScanner('b');
    const seen = s.snapshotFor('b')!.traps;
    expect(seen).toHaveLength(1);
    expect(seen[0]!.mine).toBe(false);
    expect(s.players.get('b')!.inventory[0]!.uses).toBe(2);
    steps(s, TUNING.traps.scanSeconds + 0.1);
    expect(s.snapshotFor('b')!.traps).toEqual([]);
  });

  it('finds nothing in a room without traps', () => {
    const { s } = setup();
    give(s, 'b', 'scanner');
    put(s, 'b', centre(s.building.rooms[roomIndex(2, 0, 2)]!.bounds));
    s.useScanner('b');
    expect(s.snapshotFor('b')!.traps).toEqual([]);
  });
});

describe('looking down', () => {
  it('picks the rug you look down at from a step away', () => {
    const { s, rug } = setup();
    give(s, 'a', 'snapTrap');
    const c = centre(rug.box);
    // 1.5 m from the rug centre, looking at it on the floor.
    put(s, 'a', { x: c.x + 1.5, y: c.y, z: c.z }, c);
    const p = s.players.get('a')!;
    p.state = { ...p.state, pitch: -Math.atan(TUNING.player.eyeHeight / 1.5) };
    s.placeTrap('a', trapItemId(s, 'a'));
    expect(p.busy?.kind).toBe('arm');
  });
});
