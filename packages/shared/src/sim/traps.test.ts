import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import { FURNITURE } from '../content/furniture.ts';
import { TRAP_LEVELS, trapDamage, type TrapKind, type TrapLevel } from '../content/traps.ts';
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

/** Gives a trap at a level; returns its id. */
function giveTrap(s: MatchSim, id: string, kind: TrapKind, level: TrapLevel = 1): number {
  return s.giveItem(id, { ...makeItem(0, kind), level })!.id;
}

function steps(s: MatchSim, seconds: number): void {
  for (let i = 0; i < seconds * TUNING.net.tickHz; i++) s.step();
}

const armTime = (level: TrapLevel) => TRAP_LEVELS.armSeconds[level - 1]!;

/** A room with a rug, a closed container and a door; nobody's items in the way. */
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
    const box = b.furniture.find((f) => f.room === i && FURNITURE[f.kind].container);
    const door = b.doors.find((d) => d.a === i || d.b === i);
    if (rug && box && door) {
      // Every door of the room closed and unlocked, so tests know which one the anvil takes.
      for (const d of b.doors.filter((x) => x.a === i || x.b === i)) {
        s.doors[d.id]!.locked = false;
        if (s.doors[d.id]!.open) s.setDoorOpen(d, false);
      }
      return { s, i, room, rug, box, door };
    }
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

/** A point `dist` m from the door, on the side of the given room. */
function byDoor(door: DoorInfo, roomBounds: Aabb, dist = 1): Vec3 {
  const c = centre(door.box);
  const rc = centre(roomBounds);
  const n =
    door.along === 'x' ? { x: 0, z: Math.sign(rc.z - c.z) } : { x: Math.sign(rc.x - c.x), z: 0 };
  return { x: c.x + n.x * dist, y: roomBounds.min.y, z: c.z + n.z * dist };
}

/** A far corner of the room, away from the given point. */
function farCorner(room: { bounds: Aabb }, from: Vec3): Vec3 {
  const b = room.bounds;
  const x = from.x > (b.min.x + b.max.x) / 2 ? b.min.x + 0.6 : b.max.x - 0.6;
  const z = from.z > (b.min.z + b.max.z) / 2 ? b.min.z + 0.6 : b.max.z - 0.6;
  return { x, y: b.min.y, z };
}

describe('trap upgrades', () => {
  it('a trap and a trap upgrade make the trap one level higher', () => {
    const { s } = setup();
    const a = s.players.get('a')!;
    const t = giveTrap(s, 'a', 'bearTrap');
    const [u] = give(s, 'a', 'trapUpgrade');
    s.craft('a', [t, u!]);
    expect(a.inventory.map((i) => [i.kind, i.level])).toEqual([['bearTrap', 2]]);
  });

  it('stops at level 3 and keeps the upgrade', () => {
    const { s } = setup();
    const a = s.players.get('a')!;
    const t = giveTrap(s, 'a', 'anvilTrap', 3);
    const [u] = give(s, 'a', 'trapUpgrade');
    s.craft('a', [t, u!]);
    expect(a.inventory.map((i) => i.kind).sort()).toEqual(['anvilTrap', 'trapUpgrade']);
    expect(a.inventory.find((i) => i.kind === 'anvilTrap')!.level).toBe(3);
  });

  it('needs exactly one trap and one upgrade', () => {
    const { s } = setup();
    const a = s.players.get('a')!;
    const ids = give(s, 'a', 'trapUpgrade', 'trapUpgrade');
    s.craft('a', ids);
    expect(a.inventory).toHaveLength(2);
    const t1 = giveTrap(s, 'a', 'bearTrap');
    const t2 = giveTrap(s, 'a', 'proxMine');
    s.craft('a', [t1, t2]);
    expect(a.inventory).toHaveLength(4);
  });

  it('damage climbs with level, and level 3 kills through armor', () => {
    for (const k of ['bearTrap', 'propaneTrap', 'anvilTrap', 'proxMine'] as const) {
      expect(trapDamage(k, 1)).toBeLessThan(trapDamage(k, 2));
      expect(trapDamage(k, 2)).toBeLessThan(TUNING.combat.maxHp);
      expect(trapDamage(k, 3) * (1 - TUNING.armor.reduction)).toBeGreaterThanOrEqual(
        TUNING.combat.maxHp,
      );
    }
    expect(armTime(1)).toBeLessThan(armTime(2));
    expect(armTime(2)).toBeLessThan(armTime(3));
  });
});

describe('bear traps', () => {
  /** A arms a bear trap from a corner of the room: it goes under the rug by itself. */
  function armed(level: TrapLevel = 1) {
    const ctx = setup();
    const { s, rug, room, box } = ctx;
    const id = giveTrap(s, 'a', 'bearTrap', level);
    put(s, 'a', farCorner(room, centre(rug.box)));
    put(s, 'b', inFrontOf(box, room.bounds));
    s.placeTrap('a', id);
    expect(s.players.get('a')!.busy?.kind).toBe('arm');
    expect(s.players.get('a')!.busy?.arm?.furniture?.id).toBe(rug.id);
    steps(s, armTime(level) + 0.1);
    expect(s.traps).toHaveLength(1);
    return ctx;
  }

  function stepOn(ctx: ReturnType<typeof setup>): void {
    const { s, rug } = ctx;
    put(s, 'b', centre(rug.box));
    s.step();
  }

  it('snaps on the next spy to step on the rug: low damage and snared', () => {
    const ctx = armed(1);
    const { s } = ctx;
    stepOn(ctx);
    const b = s.players.get('b')!;
    expect(b.hp).toBe(TUNING.combat.maxHp - trapDamage('bearTrap', 1));
    expect(s.snapshotFor('b')!.me.snared).toBeGreaterThan(1.5);
    const before = { ...b.state.pos };
    s.applyInput('b', sanitizeInput({ seq: 1, moveZ: 1, yaw: 0, buttons: BUTTON.jump }));
    expect(b.state.pos).toEqual(before);
    expect(s.traps).toHaveLength(0);
  });

  it('level 2 nearly kills, level 3 kills', () => {
    const two = armed(2);
    stepOn(two);
    expect(two.s.players.get('b')!.hp).toBe(TUNING.combat.maxHp - trapDamage('bearTrap', 2));
    expect(two.s.players.get('b')!.dead).toBe(false);
    const three = armed(3);
    stepOn(three);
    expect(three.s.players.get('b')!.dead).toBe(true);
  });

  it('body armor takes a quarter off one hit, then is spent', () => {
    const ctx = armed(2);
    give(ctx.s, 'b', 'armor');
    stepOn(ctx);
    const b = ctx.s.players.get('b')!;
    expect(b.hp).toBe(
      TUNING.combat.maxHp - Math.round(trapDamage('bearTrap', 2) * (1 - TUNING.armor.reduction)),
    );
    expect(b.inventory.some((i) => i.kind === 'armor')).toBe(false);
  });

  it('is not set off by jumping over it', () => {
    const { s, rug } = armed();
    put(s, 'b', { ...centre(rug.box), y: rug.box.min.y + 0.6 });
    s.players.get('b')!.state.grounded = false;
    s.step();
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp);
  });

  it('higher levels take longer to set, and moving cancels it', () => {
    const { s, rug, room } = setup();
    const id = giveTrap(s, 'a', 'bearTrap', 3);
    const corner = farCorner(room, centre(rug.box));
    put(s, 'a', corner);
    s.placeTrap('a', id);
    steps(s, armTime(1) + 0.1);
    expect(s.traps).toHaveLength(0);
    put(s, 'a', { ...corner, x: (corner.x + centre(rug.box).x) / 2 });
    steps(s, armTime(3));
    expect(s.traps).toHaveLength(0);
    expect(s.players.get('a')!.inventory.map((i) => i.kind)).toEqual(['bearTrap']);
  });

  it('says so in a room without a rug', () => {
    const { s } = setup();
    const b = s.building;
    const bare = b.rooms.findIndex(
      (_, i) => !b.furniture.some((f) => f.room === i && f.kind === 'rug'),
    );
    expect(bare).toBeGreaterThanOrEqual(0);
    const id = giveTrap(s, 'a', 'bearTrap');
    put(s, 'a', { ...centre(b.rooms[bare]!.bounds), x: b.rooms[bare]!.bounds.min.x + 0.6 });
    s.placeTrap('a', id);
    expect(s.players.get('a')!.busy).toBeNull();
    const ev = s.snapshotFor('a')!.events;
    expect(ev.some((e) => e.t === 'message' && /no free rug/i.test(e.text))).toBe(true);
  });
});

describe('propane traps', () => {
  it('goes in the nearest closed container and burns whoever opens it', () => {
    const ctx = setup();
    const { s, room, box } = ctx;
    const id = giveTrap(s, 'a', 'propaneTrap');
    const front = inFrontOf(box, room.bounds);
    put(s, 'a', front, centre(box.box));
    s.placeTrap('a', id);
    expect(s.players.get('a')!.busy?.arm?.furniture?.id).toBe(box.id);
    steps(s, armTime(1) + 0.1);
    expect(s.traps).toHaveLength(1);
    put(s, 'a', farCorner(room, front));
    put(s, 'b', front, centre(box.box));
    s.use('b');
    const b = s.players.get('b')!;
    expect(b.hp).toBe(TUNING.combat.maxHp - trapDamage('propaneTrap', 1));
    expect(s.snapshotFor('b')!.me.effects.burning).toBeGreaterThan(0);
    expect(s.traps).toHaveLength(0);
  });
});

describe('anvil traps', () => {
  function rig(level: TrapLevel = 1) {
    const ctx = setup();
    const { s, room, door } = ctx;
    const id = giveTrap(s, 'a', 'anvilTrap', level);
    put(s, 'a', byDoor(door, room.bounds), centre(door.box));
    s.placeTrap('a', id);
    expect(s.players.get('a')!.busy?.arm?.door?.id).toBe(door.id);
    steps(s, armTime(level) + 0.1);
    expect(s.traps).toHaveLength(1);
    put(s, 'a', farCorner(room, byDoor(door, room.bounds)));
    return ctx;
  }

  /** B on the far side of the door, facing it. */
  function bOutside(ctx: ReturnType<typeof setup>): void {
    const { s, door, room } = ctx;
    const inside = byDoor(door, room.bounds);
    const c = centre(door.box);
    put(s, 'b', { x: 2 * c.x - inside.x, y: c.y, z: 2 * c.z - inside.z }, c);
  }

  it('drops on whoever opens the door and stuns them', () => {
    const ctx = rig();
    bOutside(ctx);
    ctx.s.use('b');
    expect(ctx.s.doors[ctx.door.id]!.open).toBe(true);
    expect(ctx.s.players.get('b')!.hp).toBe(TUNING.combat.maxHp - trapDamage('anvilTrap', 1));
    expect(ctx.s.snapshotFor('b')!.me.effects.stunned).toBeGreaterThan(0);
    expect(ctx.s.traps).toHaveLength(0);
  });

  it('goes off when the door is kicked down', () => {
    const ctx = rig(2);
    const { s, door } = ctx;
    s.doors[door.id]!.locked = true;
    bOutside(ctx);
    for (let i = 0; i < 40 && !s.doors[door.id]!.broken; i++) {
      s.use('b');
      steps(s, TUNING.items.kickTime + 0.1);
    }
    expect(s.doors[door.id]!.broken).toBe(true);
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp - trapDamage('anvilTrap', 2));
  });

  it('needs a closed door', () => {
    const { s, room, door, i } = setup();
    for (const d of s.building.doors.filter((x) => x.a === i || x.b === i)) s.setDoorOpen(d, true);
    const id = giveTrap(s, 'a', 'anvilTrap');
    put(s, 'a', byDoor(door, room.bounds), centre(door.box));
    s.placeTrap('a', id);
    expect(s.players.get('a')!.busy).toBeNull();
  });
});

describe('proximity mines', () => {
  /** A throws a mine at the wall it faces from the room's centre. */
  function thrown(level: TrapLevel = 1) {
    const ctx = setup();
    const { s, room } = ctx;
    const id = giveTrap(s, 'a', 'proxMine', level);
    // Off the middle: the doors are in the middle of the walls.
    const c = { ...centre(room.bounds), x: centre(room.bounds).x + 3 };
    put(s, 'a', c);
    s.players.get('a')!.state.yaw = 0; // facing -z
    put(s, 'b', farCorner(room, { ...c, z: room.bounds.min.z }));
    s.placeTrap('a', id);
    steps(s, armTime(level) + 0.1);
    expect(s.projectiles.some((p) => p.kind === 'proxMine') || s.traps.length === 1).toBe(true);
    steps(s, 1.5);
    expect(s.traps).toHaveLength(1);
    return { ...ctx, mine: s.traps[0]! };
  }

  it('is thrown where you face and sticks to the first thing it hits', () => {
    const { mine, room } = thrown();
    expect(mine.pos).not.toBeNull();
    expect(mine.normal).not.toBeNull();
    expect(mine.pos!.z).toBeLessThan(centre(room.bounds).z);
    expect(mine.pos!.y).toBeCloseTo(room.bounds.min.y + TUNING.traps.mineHeight, 1);
  });

  it('thrown at a door, drops to the floor in front of it', () => {
    const { s, room, door } = setup();
    const id = giveTrap(s, 'a', 'proxMine');
    put(s, 'a', byDoor(door, room.bounds, 3), centre(door.box));
    put(s, 'b', farCorner(room, byDoor(door, room.bounds)));
    s.placeTrap('a', id);
    steps(s, armTime(1) + 1.5);
    const mine = s.traps[0]!;
    expect(mine.normal).toBeNull();
    expect(mine.pos!.y).toBe(room.bounds.min.y);
  });

  it('beeps, then blows up on the spy who comes close', () => {
    const { s, mine, room } = thrown();
    put(s, 'a', farCorner(room, mine.pos!));
    s.step();
    put(s, 'b', {
      x: mine.pos!.x + mine.normal!.x * 0.8,
      y: room.bounds.min.y,
      z: mine.pos!.z + mine.normal!.z * 0.8,
    });
    s.step();
    expect(s.snapshotFor('b')!.events.some((e) => e.t === 'sound' && e.sound === 'beep')).toBe(
      true,
    );
    steps(s, TUNING.traps.mineFuseSeconds + 0.1);
    // The blast, then a little fire.
    expect(s.players.get('b')!.hp).toBeLessThanOrEqual(
      TUNING.combat.maxHp - trapDamage('proxMine', 1),
    );
    expect(s.snapshotFor('b')!.me.effects.burning).toBeGreaterThan(0);
    expect(s.traps).toHaveLength(0);
  });
});

describe('spotting traps', () => {
  function bearAt(level: TrapLevel) {
    const ctx = setup();
    const { s, rug, room } = ctx;
    const id = giveTrap(s, 'a', 'bearTrap', level);
    put(s, 'a', farCorner(room, centre(rug.box)));
    put(s, 'b', centre(s.building.rooms[roomIndex(2, 1, 2)]!.bounds));
    s.placeTrap('a', id);
    steps(s, armTime(level) + 0.1);
    expect(s.traps).toHaveLength(1);
    return ctx;
  }

  it('level 1 blinks: anyone who can see the room spots it', () => {
    const { s, rug, room } = bearAt(1);
    expect(s.snapshotFor('a')!.traps[0]!.mine).toBe(true);
    expect(s.snapshotFor('a')!.traps[0]!.level).toBe(1);
    put(s, 'b', farCorner(room, centre(rug.box)));
    const seen = s.snapshotFor('b')!.traps;
    expect(seen).toHaveLength(1);
    expect(seen[0]!.mine).toBe(false);
  });

  it('level 2 only up close', () => {
    const { s, rug, room } = bearAt(2);
    const r = centre(rug.box);
    const corner = farCorner(room, r);
    put(s, 'b', corner);
    if (Math.hypot(corner.x - r.x, corner.z - r.z) > TRAP_LEVELS.spotRange[1]!)
      expect(s.snapshotFor('b')!.traps).toEqual([]);
    put(s, 'b', { ...r, x: rug.box.max.x + 0.5 });
    expect(s.snapshotFor('b')!.traps).toHaveLength(1);
  });

  it('level 3 never, until a scanner shows it for a while', () => {
    const { s, rug } = bearAt(3);
    put(s, 'b', { ...centre(rug.box), x: rug.box.max.x + 0.3 });
    expect(s.snapshotFor('b')!.traps).toEqual([]);
    give(s, 'b', 'scanner');
    s.useScanner('b');
    expect(s.snapshotFor('b')!.traps).toHaveLength(1);
    expect(s.players.get('b')!.inventory[0]!.uses).toBe(2);
    steps(s, TUNING.traps.scanSeconds + 0.1);
    expect(s.snapshotFor('b')!.traps).toEqual([]);
  });

  it('the scanner finds nothing in a room without traps', () => {
    const { s } = setup();
    give(s, 'b', 'scanner');
    put(s, 'b', centre(s.building.rooms[roomIndex(2, 0, 2)]!.bounds));
    s.useScanner('b');
    expect(s.snapshotFor('b')!.traps).toEqual([]);
  });
});
