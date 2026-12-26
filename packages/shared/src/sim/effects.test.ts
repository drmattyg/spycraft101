import { describe, expect, it } from 'vitest';
import { EFFECTS } from '../content/effects.ts';
import { TUNING } from '../content/tuning.ts';
import type { ItemKind } from '../content/items.ts';
import type { FurnitureInfo } from '../world/building.ts';
import type { Aabb } from '../world/collision.ts';
import type { Vec3 } from '../util/math.ts';
import { makeItem } from './items.ts';
import { MatchSim, type PickRing } from './match-sim.ts';
import { BUTTON } from './movement.ts';

const HZ = TUNING.net.tickHz;
const centre = (b: Aabb): Vec3 => ({
  x: (b.min.x + b.max.x) / 2,
  y: b.min.y,
  z: (b.min.z + b.max.z) / 2,
});

function setup() {
  const s = new MatchSim(4242, 7);
  s.addPlayer('a', 'walther');
  s.addPlayer('b', 'ginger');
  s.floorItems = [];
  for (const p of s.players.values()) p.inventory = [];
  return s;
}

function put(s: MatchSim, id: string, pos: Vec3, lookAt?: Vec3, pitch = 0): void {
  const p = s.players.get(id)!;
  const yaw = lookAt ? Math.atan2(-(lookAt.x - pos.x), -(lookAt.z - pos.z)) : p.state.yaw;
  p.state = { ...p.state, pos: { ...pos }, yaw, pitch, vy: 0, grounded: true };
  p.history = [{ tick: s.tick, pos: { ...pos } }];
}

function give(s: MatchSim, id: string, ...kinds: ItemKind[]): number[] {
  return kinds.map((k) => s.giveItem(id, makeItem(0, k))!.id);
}

function steps(s: MatchSim, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * HZ); i++) s.step();
}

/** Stands in front of a piece of furniture, facing it. */
function inFront(s: MatchSim, id: string, f: FurnitureInfo, dist = 0.8): void {
  const c = centre(f.box);
  const fwd = { x: -Math.sin(f.facing), z: -Math.cos(f.facing) };
  const depth = Math.max(f.box.max.x - f.box.min.x, f.box.max.z - f.box.min.z) / 2;
  const y = s.building.rooms[f.room]!.bounds.min.y;
  put(s, id, { x: c.x + fwd.x * (depth + dist), y, z: c.z + fwd.z * (depth + dist) }, { ...c, y });
}

const messages = (s: MatchSim, id: string) =>
  s
    .snapshotFor(id)!
    .events.filter((e) => e.t === 'message')
    .map((e) => (e as { text: string }).text);

function roomCentre(s: MatchSim, room: number): Vec3 {
  return centre(s.building.rooms[room]!.bounds);
}

function notchTime(r: PickRing, from: number): number {
  const a = -r.phase / r.speed;
  const period = (Math.PI * 2) / Math.abs(r.speed);
  return a + Math.ceil((from - a) / period) * period;
}

function solve(s: MatchSim, id: string): void {
  const p = s.players.get(id)!;
  const b = p.busy!;
  const pick = b.pick!;
  let t = (s.tick - b.startTick) / HZ;
  for (let i = 0; i < pick.rings.length; i++) {
    t = notchTime(pick.rings[i]!, t + 0.01);
    while ((s.tick - b.startTick) / HZ < t) s.step();
    s.pickPress(id, t);
  }
}

describe('status effects', () => {
  it('every room has a fire extinguisher on the wall', () => {
    for (const seed of [1, 2, 3, 4242, 99]) {
      const s = new MatchSim(seed, 1);
      for (const r of s.building.rooms) {
        expect(
          s.building.furniture.some((f) => f.room === r.index && f.kind === 'extinguisher'),
        ).toBe(true);
      }
    }
  });

  it('burning hurts every second until it runs out; poison stops at 10 HP', () => {
    const s = setup();
    const a = s.players.get('a')!;
    s.applyEffect('a', 'burning', 'b');
    expect(s.snapshotFor('a')!.me.effects.burning).toBeCloseTo(EFFECTS.burning.seconds, 1);
    steps(s, EFFECTS.burning.seconds + 2);
    expect(a.hp).toBe(TUNING.combat.maxHp - EFFECTS.burning.dps * EFFECTS.burning.seconds);
    expect(s.snapshotFor('a')!.me.effects.burning).toBe(0);
    a.hp = 20;
    s.applyEffect('a', 'poisoned', 'b');
    steps(s, 30);
    expect(a.hp).toBe(EFFECTS.poisoned.floorHp);
    expect(a.dead).toBe(false);
  });

  it('the opponent sees that you are on fire', () => {
    const s = setup();
    const room = s.building.rooms[0]!;
    put(s, 'a', roomCentre(s, 0));
    put(s, 'b', { ...roomCentre(s, 0), x: room.bounds.min.x + 1 });
    s.applyEffect('a', 'burning', null);
    expect(s.snapshotFor('b')!.others[0]!.effects.burning).toBeGreaterThan(0);
  });

  it('the extinguisher puts you out', () => {
    const s = setup();
    const ext = s.building.furniture.find((f) => f.kind === 'extinguisher')!;
    inFront(s, 'a', ext);
    s.applyEffect('a', 'burning', 'b');
    s.use('a');
    expect(messages(s, 'a')).toContain('Whoosh! The fire is out.');
    expect(s.snapshotFor('a')!.me.effects.burning).toBe(0);
    const hp = s.players.get('a')!.hp;
    steps(s, 3);
    expect(s.players.get('a')!.hp).toBe(hp);
  });

  it('stunned: you can neither move nor fire', () => {
    const s = setup();
    const a = s.players.get('a')!;
    const start = { ...a.state.pos };
    s.applyEffect('a', 'stunned', 'b');
    for (let i = 1; i <= 20; i++)
      s.applyInput('a', {
        seq: i,
        moveX: 0,
        moveZ: 1,
        yaw: a.state.yaw,
        pitch: 0,
        buttons: BUTTON.fire,
      });
    expect(Math.hypot(a.state.pos.x - start.x, a.state.pos.z - start.z)).toBe(0);
    expect(s.snapshotFor('a')!.events.some((e) => e.t === 'shot')).toBe(false);
    steps(s, EFFECTS.stunned.seconds + 0.1);
    s.applyInput('a', { seq: 21, moveX: 0, moveZ: 1, yaw: a.state.yaw, pitch: 0, buttons: 0 });
    expect(Math.hypot(a.state.pos.x - start.x, a.state.pos.z - start.z)).toBeGreaterThan(0);
  });

  it('dying clears effects', () => {
    const s = setup();
    s.applyEffect('a', 'burning', 'b');
    s.players.get('a')!.hp = 1;
    steps(s, 1.1);
    expect(s.players.get('a')!.dead).toBe(true);
    expect(s.snapshotFor('a')!.me.effects.burning).toBe(0);
  });
});

/** A closed chest of drawers or TV with nothing opened yet. */
function closedContainer(s: MatchSim): FurnitureInfo {
  return s.building.furniture.find((f) => f.kind === 'drawers' && f.room !== 0)!;
}

describe('propane trap', () => {
  it('crafts, hides in a closed drawer, and blows up on whoever opens it', () => {
    const s = setup();
    s.craft('a', give(s, 'a', 'propaneTank', 'string'));
    const trap = s.players.get('a')!.inventory.find((i) => i.kind === 'rigTrap')!;
    expect(trap.parts).toEqual(['propaneTank', 'string']);
    const f = closedContainer(s);
    inFront(s, 'a', f);
    s.placeTrap('a', trap.id);
    expect(s.players.get('a')!.busy?.kind).toBe('arm');
    steps(s, TUNING.traps.armTime + 0.1);
    expect(s.traps.map((t) => t.kind)).toEqual(['propane']);
    // B opens it.
    put(s, 'a', roomCentre(s, f.room === 0 ? 8 : 0));
    inFront(s, 'b', f);
    s.snapshotFor('b');
    s.use('b');
    const snap = s.snapshotFor('b')!;
    expect(snap.events.some((e) => e.t === 'explosion' && e.kind === 'propane')).toBe(true);
    expect(snap.me.hp).toBe(TUNING.combat.maxHp - TUNING.traps.levelDamage[1]!);
    expect(snap.me.effects.burning).toBeGreaterThan(0);
    expect(s.traps).toEqual([]);
    expect(messages(s, 'a')).toContain('Your nasty trap went off.');
  });

  it('aimed at an open container, goes on the floor instead', () => {
    const s = setup();
    const [id] = give(s, 'a', 'propaneTank');
    const f = closedContainer(s);
    inFront(s, 'a', f);
    s.use('a');
    s.placeTrap('a', id!);
    expect(s.players.get('a')!.busy?.arm?.furniture).toBeNull();
    expect(s.players.get('a')!.busy?.arm?.pos).not.toBeNull();
  });

  it('snippers aimed at the container disarm it', () => {
    const s = setup();
    const [id] = give(s, 'a', 'propaneTank');
    const f = closedContainer(s);
    inFront(s, 'a', f);
    s.placeTrap('a', id!);
    steps(s, TUNING.traps.armTime + 0.1);
    give(s, 'b', 'snippers');
    inFront(s, 'b', f);
    s.disarm('b');
    expect(s.players.get('b')!.busy?.furniture?.id).toBe(f.id);
    solve(s, 'b');
    expect(s.traps).toEqual([]);
    expect(s.players.get('b')!.inventory.some((i) => i.kind === 'propaneTank')).toBe(true);
  });
});

describe('proximity mine', () => {
  function armedMine() {
    const s = setup();
    s.craft('a', give(s, 'a', 'explosive', 'battery'));
    const mine = s.players.get('a')!.inventory.find((i) => i.kind === 'rigTrap')!;
    // A ground-floor room with no rug, so the mine goes on the floor.
    const bare = s.building.rooms.find(
      (r) =>
        r.index !== 0 &&
        r.floor === 0 &&
        !s.building.furniture.some((f) => f.room === r.index && f.kind === 'rug'),
    )!;
    const at = roomCentre(s, bare.index);
    put(s, 'a', at, undefined, -1);
    put(s, 'b', roomCentre(s, 0));
    s.placeTrap('a', mine.id);
    steps(s, TUNING.traps.armTime + 0.1);
    expect(s.traps.map((t) => t.kind)).toEqual(['proxMine']);
    return { s, at };
  }

  it("doesn't go off under its owner, then beeps and blows up when someone comes close", () => {
    const { s, at } = armedMine();
    steps(s, 1);
    expect(s.traps).toHaveLength(1);
    // A walks away; B walks up.
    put(s, 'a', { ...at, x: at.x + 3.5 });
    put(s, 'b', { ...at, x: at.x - 0.8 });
    s.snapshotFor('b');
    s.step();
    expect(s.snapshotFor('b')!.events.some((e) => e.t === 'sound' && e.sound === 'beep')).toBe(
      true,
    );
    steps(s, TUNING.traps.mineFuseSeconds + 0.1);
    const b = s.snapshotFor('b')!;
    expect(b.me.hp).toBeLessThan(TUNING.combat.maxHp - 20);
    expect(b.me.effects.burning).toBeGreaterThan(0);
    // A was outside the blast.
    expect(s.players.get('a')!.hp).toBe(TUNING.combat.maxHp);
    expect(s.traps).toEqual([]);
  });

  it('the scanner shows it with its position; snippers looking down at it disarm it', () => {
    const { s, at } = armedMine();
    put(s, 'a', { ...at, x: at.x + 5 });
    give(s, 'b', 'scanner', 'snippers');
    const d = 2;
    put(s, 'b', { ...at, x: at.x - d }, at, -Math.atan(TUNING.player.eyeHeight / d));
    s.useScanner('b');
    const seen = s.snapshotFor('b')!.traps;
    expect(seen).toHaveLength(1);
    expect(seen[0]!.pos).toMatchObject({ x: at.x, z: at.z });
    s.disarm('b');
    expect(s.players.get('b')!.busy?.kind).toBe('disarm');
    solve(s, 'b');
    expect(s.traps).toEqual([]);
    const back = s.players.get('b')!.inventory.find((i) => i.kind === 'rigTrap');
    expect(back?.parts).toEqual(['explosive', 'battery']);
  });
});
