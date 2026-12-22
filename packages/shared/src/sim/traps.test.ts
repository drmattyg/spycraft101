import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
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

function give(s: MatchSim, id: string, ...kinds: ItemKind[]): number[] {
  return kinds.map((k) => s.giveItem(id, makeItem(0, k))!.id);
}

/** Gives a crafted trap with these parts; returns its id. */
function giveTrap(s: MatchSim, id: string, ...parts: ItemKind[]): number {
  if (parts.length === 1) return give(s, id, parts[0]!)[0]!;
  return s.giveItem(id, { ...makeItem(0, 'rigTrap'), parts })!.id;
}

const [L1, L2, L3] = TUNING.traps.levelDamage as unknown as [number, number, number];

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

describe('crafting', () => {
  it('needs two or three parts with at least one dangerous', () => {
    const { s } = setup();
    const a = s.players.get('a')!;
    s.craft('a', give(s, 'a', 'springSnap'));
    expect(a.inventory.map((i) => i.kind)).toEqual(['springSnap']);
    a.inventory = [];
    s.craft('a', give(s, 'a', 'battery', 'string'));
    expect(a.inventory.map((i) => i.kind).sort()).toEqual(['battery', 'string']);
    a.inventory = [];
    s.craft('a', give(s, 'a', 'explosive', 'battery', 'string', 'springSnap'));
    expect(a.inventory).toHaveLength(4);
  });

  it('turns any mix of parts into one trap that remembers them', () => {
    const { s } = setup();
    s.craft('a', give(s, 'a', 'springSnap', 'propaneTank', 'battery'));
    const inv = s.players.get('a')!.inventory;
    expect(inv).toHaveLength(1);
    expect(inv[0]!.kind).toBe('rigTrap');
    expect(inv[0]!.parts).toEqual(['springSnap', 'propaneTank', 'battery']);
  });

  it('unequips a revolver used up by crafting', () => {
    const { s } = setup();
    const ids = give(s, 'a', 'string', 'revolver');
    const a = s.players.get('a')!;
    s.equip('a', ids[1]!);
    s.craft('a', ids);
    expect(a.equipped).toBeNull();
  });
});

describe('rug traps', () => {
  function armed(...parts: ItemKind[]) {
    const ctx = setup();
    const { s, rug, room } = ctx;
    const id = giveTrap(s, 'a', ...parts);
    put(s, 'a', centre(rug.box));
    s.players.get('a')!.state.pitch = -1;
    put(s, 'b', inFrontOf(ctx.mount, room.bounds));
    s.placeTrap('a', id);
    expect(s.players.get('a')!.busy?.kind).toBe('arm');
    expect(s.players.get('a')!.busy?.arm?.furniture?.id).toBe(rug.id);
    steps(s, TUNING.traps.armTime + 0.1);
    expect(s.traps).toHaveLength(1);
    return ctx;
  }

  function stepOn(ctx: ReturnType<typeof setup>): void {
    const { s, rug } = ctx;
    put(s, 'a', { ...centre(rug.box), x: rug.box.max.x + 3 });
    put(s, 'b', centre(rug.box));
    s.step();
  }

  it('a spring snap on its own: arms under its owner, then hurts and snares the next spy', () => {
    const ctx = armed('springSnap');
    const { s } = ctx;
    steps(s, 0.5);
    expect(s.players.get('a')!.hp).toBe(TUNING.combat.maxHp);
    stepOn(ctx);
    const b = s.players.get('b')!;
    expect(b.hp).toBe(TUNING.combat.maxHp - L1);
    expect(s.snapshotFor('b')!.me.snared).toBeGreaterThan(1.5);
    const before = { ...b.state.pos };
    s.applyInput('b', sanitizeInput({ seq: 1, moveZ: 1, yaw: 0, buttons: BUTTON.jump }));
    expect(b.state.pos).toEqual(before);
    expect(s.traps).toHaveLength(0);
  });

  it('two parts nearly kill', () => {
    const ctx = armed('springSnap', 'string');
    stepOn(ctx);
    expect(ctx.s.players.get('b')!.hp).toBe(TUNING.combat.maxHp - L2);
    expect(ctx.s.players.get('b')!.dead).toBe(false);
  });

  it('three parts kill', () => {
    const ctx = armed('springSnap', 'string', 'battery');
    stepOn(ctx);
    expect(ctx.s.players.get('b')!.dead).toBe(true);
  });

  it('body armor takes a quarter off one hit, then is spent', () => {
    const ctx = armed('springSnap', 'string');
    give(ctx.s, 'b', 'armor');
    stepOn(ctx);
    const b = ctx.s.players.get('b')!;
    expect(b.hp).toBe(TUNING.combat.maxHp - Math.round(L2 * (1 - TUNING.armor.reduction)));
    expect(b.inventory.some((i) => i.kind === 'armor')).toBe(false);
  });

  it('three parts still kill through armor', () => {
    expect(L3 * (1 - TUNING.armor.reduction)).toBeGreaterThanOrEqual(TUNING.combat.maxHp);
  });

  it('does not spare its owner once they step off and back on', () => {
    const { s, rug } = armed('springSnap');
    put(s, 'a', { ...centre(rug.box), x: rug.box.max.x + 3 });
    s.step();
    put(s, 'a', centre(rug.box));
    s.step();
    expect(s.players.get('a')!.hp).toBe(TUNING.combat.maxHp - L1);
  });

  it('is not set off by jumping over it', () => {
    const { s, rug } = armed('springSnap');
    put(s, 'b', { ...centre(rug.box), y: rug.box.min.y + 0.6 });
    s.players.get('b')!.state.grounded = false;
    s.step();
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp);
  });

  it('is not armed if you move while arming', () => {
    const { s, rug } = setup();
    const id = giveTrap(s, 'a', 'springSnap');
    put(s, 'a', centre(rug.box));
    s.players.get('a')!.state.pitch = -1;
    s.placeTrap('a', id);
    steps(s, TUNING.traps.armTime / 2);
    put(s, 'a', { ...centre(rug.box), x: centre(rug.box).x + 2 });
    steps(s, TUNING.traps.armTime);
    expect(s.traps).toHaveLength(0);
    expect(s.players.get('a')!.inventory.map((i) => i.kind)).toEqual(['springSnap']);
  });

  it('string and battery alone are not traps', () => {
    const { s, rug } = setup();
    const [id] = give(s, 'a', 'string');
    put(s, 'a', centre(rug.box));
    s.placeTrap('a', id!);
    expect(s.players.get('a')!.busy).toBeNull();
  });
});

describe('door traps', () => {
  function rig(...parts: ItemKind[]) {
    const ctx = setup();
    const { s, room, door } = ctx;
    if (s.doors[door.id]!.open) s.setDoorOpen(door, false);
    s.doors[door.id]!.locked = false;
    const id = giveTrap(s, 'a', ...parts);
    put(s, 'a', byDoor(door, room.bounds), centre(door.box));
    s.placeTrap('a', id);
    expect(s.players.get('a')!.busy?.arm?.door?.id).toBe(door.id);
    steps(s, TUNING.traps.armTime + 0.1);
    expect(s.traps).toHaveLength(1);
    put(s, 'a', { x: room.bounds.min.x + 0.5, y: room.bounds.min.y, z: room.bounds.min.z + 0.5 });
    return ctx;
  }

  /** B on the far side of the door, facing it. */
  function bOutside(ctx: ReturnType<typeof setup>): void {
    const { s, door, room } = ctx;
    const inside = byDoor(door, room.bounds);
    const c = centre(door.box);
    put(s, 'b', { x: 2 * c.x - inside.x, y: c.y, z: 2 * c.z - inside.z }, c);
  }

  it('a revolver on its own shoots whoever opens the door', () => {
    const ctx = rig('revolver');
    bOutside(ctx);
    ctx.s.use('b');
    expect(ctx.s.doors[ctx.door.id]!.open).toBe(true);
    expect(ctx.s.players.get('b')!.hp).toBe(TUNING.combat.maxHp - L1);
    const ev = ctx.s.snapshotFor('b')!.events;
    expect(ev.some((e) => e.t === 'sound' && e.sound === 'gunshot')).toBe(true);
    expect(ctx.s.traps).toHaveLength(0);
  });

  it('goes off when the door is kicked down', () => {
    const ctx = rig('revolver', 'string');
    const { s, door } = ctx;
    s.doors[door.id]!.locked = true;
    bOutside(ctx);
    for (let i = 0; i < 40 && !s.doors[door.id]!.broken; i++) {
      s.use('b');
      steps(s, TUNING.items.kickTime + 0.1);
    }
    expect(s.doors[door.id]!.broken).toBe(true);
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp - L2);
  });

  it('cannot be rigged on an open door', () => {
    const { s, room, door } = setup();
    s.doors[door.id]!.locked = false;
    s.setDoorOpen(door, true);
    const id = giveTrap(s, 'a', 'revolver');
    put(s, 'a', byDoor(door, room.bounds), centre(door.box));
    s.placeTrap('a', id);
    expect(s.players.get('a')!.busy?.arm?.door ?? null).toBeNull();
  });
});

describe('floor traps', () => {
  it('a spring snap on the floor catches the next spy to come close', () => {
    const { s, room, rug } = setup();
    // A corner of the room, off the rug.
    const at = { x: room.bounds.min.x + 1.2, y: room.bounds.min.y, z: room.bounds.min.z + 1.2 };
    expect(at.x < rug.box.min.x || at.z < rug.box.min.z).toBe(true);
    const id = giveTrap(s, 'a', 'springSnap');
    put(s, 'a', at);
    s.players.get('a')!.state.pitch = -1;
    put(s, 'b', { ...at, x: at.x + 4 });
    s.placeTrap('a', id);
    steps(s, TUNING.traps.armTime + 0.1);
    expect(s.traps[0]!.pos).not.toBeNull();
    put(s, 'a', { ...at, z: at.z + 4 });
    s.step();
    put(s, 'b', { ...at, x: at.x + 0.5 });
    s.step();
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp - L1);
  });
});

describe('hidden traps and the scanner', () => {
  it('only the owner sees a trap until a scanner reveals it, for a while', () => {
    const { s, rug, room, mount } = setup();
    const id = giveTrap(s, 'a', 'springSnap');
    put(s, 'a', centre(rug.box));
    s.players.get('a')!.state.pitch = -1;
    put(s, 'b', inFrontOf(mount, room.bounds));
    s.placeTrap('a', id);
    steps(s, TUNING.traps.armTime + 0.1);
    expect(s.snapshotFor('a')!.traps).toHaveLength(1);
    expect(s.snapshotFor('a')!.traps[0]!.mine).toBe(true);
    expect(s.snapshotFor('a')!.traps[0]!.parts).toEqual(['springSnap']);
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
