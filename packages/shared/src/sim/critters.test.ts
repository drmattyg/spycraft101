import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import type { WeaponKind } from '../content/weapons.ts';
import { roomIndex } from '../world/building.ts';
import type { Vec3 } from '../util/math.ts';
import { makeItem } from './items.ts';
import { MatchSim } from './match-sim.ts';
import { BUTTON, sanitizeInput } from './movement.ts';

function duel(gap = 3): MatchSim {
  const s = new MatchSim(1234, 99);
  s.addPlayer('a', 'walther');
  s.addPlayer('b', 'ginger');
  s.floorItems = [];
  for (const p of s.players.values()) p.inventory = [];
  const c = centre(s);
  put(s, 'a', { ...c, x: c.x - gap / 2 }, { ...c, x: c.x + gap / 2 });
  put(s, 'b', { ...c, x: c.x + gap / 2 }, { ...c, x: c.x - gap / 2 });
  return s;
}

function centre(s: MatchSim): Vec3 {
  const r = s.building.rooms[roomIndex(1, 0, 0)]!.bounds;
  return { x: (r.min.x + r.max.x) / 2, y: r.min.y, z: (r.min.z + r.max.z) / 2 };
}

function put(s: MatchSim, id: string, pos: Vec3, lookAt: Vec3): void {
  const p = s.players.get(id)!;
  const yaw = Math.atan2(-(lookAt.x - pos.x), -(lookAt.z - pos.z));
  p.state = { ...p.state, pos, yaw, pitch: 0 };
  p.history = [{ tick: s.tick, pos }];
}

function arm(s: MatchSim, kind: WeaponKind): void {
  const g = s.giveItem('a', makeItem(0, kind as never))!;
  s.equip('a', g.id);
}

let seq = 0;
function fire(s: MatchSim, pitch = 0): void {
  const yaw = s.players.get('a')!.state.yaw;
  s.applyInput('a', sanitizeInput({ seq: ++seq, yaw, pitch, buttons: BUTTON.fire }));
  s.applyInput('a', sanitizeInput({ seq: ++seq, yaw, pitch, buttons: 0 }));
}

function fly(s: MatchSim): void {
  for (let i = 0; i < 90 && s.projectiles.length; i++) s.step();
}

const effects = (s: MatchSim, id: string) => s.snapshotFor(id)!.me.effects;

describe('web shooter', () => {
  it('a web that hits a spy sticks them', () => {
    const s = duel(5);
    arm(s, 'webShooter');
    fire(s);
    expect(s.projectiles[0]!.kind).toBe('web');
    fly(s);
    expect(effects(s, 'b').webbed).toBeGreaterThan(9);
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp);
  });

  it('a web that misses leaves a sticky patch for the next spy, then it is used up', () => {
    const s = duel(3);
    arm(s, 'webShooter');
    const b = s.players.get('b')!;
    b.state = { ...b.state, pos: { ...b.state.pos, z: b.state.pos.z + 2.5 } };
    fire(s);
    fly(s);
    expect(s.hazards).toHaveLength(1);
    expect(s.snapshotFor('b')!.hazards[0]!.kind).toBe('web');
    expect(effects(s, 'b').webbed).toBe(0);
    const patch = s.hazards[0]!.pos;
    put(s, 'b', { ...patch, y: centre(s).y }, centre(s));
    s.step();
    expect(effects(s, 'b').webbed).toBeGreaterThan(9);
    expect(s.hazards).toHaveLength(0);
  });
});

describe('fart gun', () => {
  it('leaves a gas cloud that makes the target woozy and does no damage', () => {
    const s = duel(3);
    arm(s, 'fartGun');
    fire(s);
    expect(effects(s, 'b').woozy).toBeGreaterThan(0);
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp);
    expect(s.hazards.some((h) => h.kind === 'gas')).toBe(true);
    for (let i = 0; i < TUNING.hazards.gasSeconds * TUNING.net.tickHz + 1; i++) s.step();
    expect(s.hazards).toHaveLength(0);
  });
});

describe('chicken gun', () => {
  function hatchOne(): MatchSim {
    const s = duel(4);
    arm(s, 'chickenGun');
    fire(s);
    fly(s);
    return s;
  }

  it('an egg does no damage and hatches a chicken that wanders its room', () => {
    const s = hatchOne();
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp);
    expect(s.chickens).toHaveLength(1);
    const room = s.chickens[0]!.room;
    const start = { ...s.chickens[0]!.pos };
    for (let i = 0; i < 300; i++) s.step();
    const c = s.chickens[0]!;
    expect(Math.hypot(c.pos.x - start.x, c.pos.z - start.z)).toBeGreaterThan(0.1);
    const b = s.building.rooms[room]!.bounds;
    expect(c.pos.x).toBeGreaterThan(b.min.x);
    expect(c.pos.x).toBeLessThan(b.max.x);
    expect(c.pos.z).toBeGreaterThan(b.min.z);
    expect(c.pos.z).toBeLessThan(b.max.z);
    expect(s.snapshotFor('a')!.chickens).toHaveLength(1);
  });

  it('chickens are only sent to players who can see the room', () => {
    const s = hatchOne();
    const top = s.building.rooms[roomIndex(1, 2, 0)]!.bounds;
    put(s, 'a', { x: top.min.x + 1, y: top.min.y, z: top.min.z + 1 }, top.max);
    put(s, 'b', { x: top.min.x + 2, y: top.min.y, z: top.min.z + 1 }, top.max);
    expect(s.snapshotFor('a')!.chickens).toHaveLength(0);
  });

  it('shooting a chicken pops it into a cooked chicken that heals and cures poison', () => {
    const s = hatchOne();
    const c = s.chickens[0]!;
    const p = s.players.get('a')!;
    p.inventory = [];
    arm(s, 'handgun');
    // Move the chicken 2 m in front of A, B out of the way, and shoot down at it.
    const at = p.state.pos;
    c.pos = { x: at.x + 2, y: at.y, z: at.z };
    c.room = roomIndex(1, 0, 0);
    put(s, 'b', { ...at, z: at.z + 3 }, at);
    put(s, 'a', at, c.pos);
    p.cooldown = 0;
    const drop = TUNING.combat.rayHeight - TUNING.critters.chickenHeight / 2;
    fire(s, -Math.atan2(drop, 2));
    expect(s.chickens).toHaveLength(0);
    const ev = s.snapshotFor('a')!.events;
    expect(ev.some((e) => e.t === 'explosion' && e.kind === 'chicken')).toBe(true);
    const cooked = s.floorItems.find((f) => f.item.kind === 'cookedChicken');
    expect(cooked).toBeDefined();

    p.hp = 30;
    p.effects.poisoned.until = s.tick + 1000;
    put(s, 'a', { ...cooked!.pos, x: cooked!.pos.x - 0.8 }, cooked!.pos);
    p.state = { ...p.state, pitch: -1 };
    s.use('a');
    expect(p.hp).toBe(30 + TUNING.critters.cookedChickenHeal);
    expect(effects(s, 'a').poisoned).toBe(0);
    expect(s.floorItems.some((f) => f.item.kind === 'cookedChicken')).toBe(false);
  });
});
