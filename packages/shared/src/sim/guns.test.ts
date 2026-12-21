import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import { WEAPONS, type WeaponKind } from '../content/weapons.ts';
import { ITEMS } from '../content/items.ts';
import { roomIndex } from '../world/building.ts';
import type { Vec3 } from '../util/math.ts';
import { makeItem } from './items.ts';
import { MatchSim } from './match-sim.ts';
import { BUTTON, sanitizeInput } from './movement.ts';

/** A and B in the middle ground-floor room, `gap` metres apart, A facing B. */
function duel(gap = 3): MatchSim {
  const s = new MatchSim(1234, 99);
  s.addPlayer('a', 'walther');
  s.addPlayer('b', 'ginger');
  s.floorItems = [];
  for (const p of s.players.values()) p.inventory = [];
  const r = s.building.rooms[roomIndex(1, 0, 0)]!.bounds;
  const c = { x: (r.min.x + r.max.x) / 2, y: r.min.y, z: (r.min.z + r.max.z) / 2 };
  put(s, 'a', { ...c, x: c.x - gap / 2 }, { ...c, x: c.x + gap / 2 });
  put(s, 'b', { ...c, x: c.x + gap / 2 }, { ...c, x: c.x - gap / 2 });
  return s;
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
function fire(s: MatchSim): void {
  const p = s.players.get('a')!;
  s.applyInput('a', sanitizeInput({ seq: ++seq, yaw: p.state.yaw, buttons: BUTTON.fire }));
  s.applyInput('a', sanitizeInput({ seq: ++seq, yaw: p.state.yaw, buttons: 0 }));
}

const effects = (s: MatchSim, id: string) => s.snapshotFor(id)!.me.effects;

describe('new guns', () => {
  it('taser stuns', () => {
    const s = duel();
    arm(s, 'taser');
    fire(s);
    expect(effects(s, 'b').stunned).toBeGreaterThan(2.5);
  });

  it('laser sets on fire', () => {
    const s = duel(6);
    arm(s, 'laser');
    fire(s);
    expect(effects(s, 'b').burning).toBeGreaterThan(0);
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp - WEAPONS.laser.damage);
  });

  it('blowgun poisons', () => {
    const s = duel(6);
    arm(s, 'blowgun');
    fire(s);
    expect(effects(s, 'b').poisoned).toBeGreaterThan(0);
  });

  it('the flamethrower only reaches a few metres', () => {
    const near = duel(3);
    arm(near, 'flamethrower');
    fire(near);
    expect(effects(near, 'b').burning).toBeGreaterThan(0);
    const far = duel(6);
    arm(far, 'flamethrower');
    fire(far);
    expect(effects(far, 'b').burning).toBe(0);
  });

  it('the submachine gun fires fast and uses a round per shot', () => {
    const s = duel(5);
    arm(s, 'smg');
    const gun = s.players.get('a')!.inventory[0]!;
    for (let i = 0; i < 20; i++) {
      fire(s);
      s.step();
    }
    // 20 ticks at 30 Hz is 0.67 s: about 7 shots at 0.09 s each.
    expect(ITEMS.smg.uses - gun.uses!).toBeGreaterThanOrEqual(6);
  });

  it('the RPG launches a rocket that flies, shows up in snapshots, and blows up on the target', () => {
    const s = duel(6);
    arm(s, 'rpg');
    fire(s);
    expect(s.projectiles).toHaveLength(1);
    s.step();
    expect(s.snapshotFor('b')!.projectiles).toHaveLength(1);
    for (let i = 0; i < 30 && s.projectiles.length; i++) s.step();
    expect(s.projectiles).toHaveLength(0);
    const b = s.snapshotFor('b')!;
    expect(b.events.some((e) => e.t === 'explosion' && e.kind === 'rocket')).toBe(true);
    expect(b.me.hp).toBeLessThan(TUNING.combat.maxHp - 30);
    // The shooter, 6 m back, is outside the blast.
    expect(s.players.get('a')!.hp).toBe(TUNING.combat.maxHp);
  });

  it('a rocket fired at a wall explodes there', () => {
    const s = duel(3);
    arm(s, 'rpg');
    const a = s.players.get('a')!;
    a.state = { ...a.state, yaw: a.state.yaw + Math.PI };
    fire(s);
    for (let i = 0; i < 30 && s.projectiles.length; i++) s.step();
    expect(s.projectiles).toHaveLength(0);
  });
});

describe('one of each gun', () => {
  function pickUp(s: MatchSim, kind: 'shotgun' | 'revolver'): void {
    const a = s.players.get('a')!;
    const pos = { ...a.state.pos, x: a.state.pos.x + 0.8 };
    s.floorItems.push({ item: makeItem(500 + s.floorItems.length, kind), pos, room: 4 });
    const p = s.players.get('a')!;
    p.state = { ...p.state, yaw: Math.atan2(-(pos.x - p.state.pos.x), 0), pitch: 0 };
    s.floorItems[s.floorItems.length - 1]!.room = s.building.rooms.find(
      (r) =>
        pos.x >= r.bounds.min.x &&
        pos.x <= r.bounds.max.x &&
        pos.z >= r.bounds.min.z &&
        pos.z <= r.bounds.max.z &&
        Math.abs(pos.y - r.bounds.min.y) < 0.5,
    )!.index;
    s.use('a');
  }

  it('a second shotgun just adds its rounds; revolvers stack', () => {
    const s = duel(6);
    pickUp(s, 'shotgun');
    pickUp(s, 'shotgun');
    const inv = s.players.get('a')!.inventory;
    expect(inv.filter((i) => i.kind === 'shotgun')).toHaveLength(1);
    expect(inv[0]!.uses).toBe(ITEMS.shotgun.uses * 2);
    pickUp(s, 'revolver');
    pickUp(s, 'revolver');
    expect(s.players.get('a')!.inventory.filter((i) => i.kind === 'revolver')).toHaveLength(2);
  });
});
