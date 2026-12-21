import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import { WEAPONS, damageAt } from '../content/weapons.ts';
import { roomAt, roomIndex } from '../world/building.ts';
import type { Vec3 } from '../util/math.ts';
import { positionAt, rayHitsCylinder, rayHitsCylinder3 } from './combat.ts';
import { MatchSim } from './match-sim.ts';
import { BUTTON, sanitizeInput } from './movement.ts';

describe('rayHitsCylinder', () => {
  it('hits a cylinder ahead at the right distance and misses beside it', () => {
    const o = { x: 0, y: 1.5, z: 0 };
    expect(rayHitsCylinder(o, 1, 0, { x: 5, y: 0, z: 0 }, 0.5, 1.7)).toBeCloseTo(4.5);
    expect(rayHitsCylinder(o, 1, 0, { x: 5, y: 0, z: 1 }, 0.5, 1.7)).toBeNull();
    expect(rayHitsCylinder(o, -1, 0, { x: 5, y: 0, z: 0 }, 0.5, 1.7)).toBeNull();
    expect(rayHitsCylinder({ ...o, y: 2 }, 1, 0, { x: 5, y: 0, z: 0 }, 0.5, 1.7)).toBeNull();
  });
});

describe('positionAt', () => {
  it('interpolates history', () => {
    const h = [
      { tick: 10, pos: { x: 0, y: 0, z: 0 } },
      { tick: 12, pos: { x: 2, y: 0, z: 0 } },
    ];
    expect(positionAt(h, 11)!.x).toBeCloseTo(1);
    expect(positionAt(h, 5)!.x).toBe(0);
    expect(positionAt(h, 20)!.x).toBe(2);
  });
});

describe('damage falloff', () => {
  it('shotgun is full damage close and weaker far', () => {
    expect(damageAt(WEAPONS.shotgun, 2)).toBe(WEAPONS.shotgun.damage);
    expect(damageAt(WEAPONS.shotgun, 15)).toBeCloseTo(
      WEAPONS.shotgun.damage * WEAPONS.shotgun.falloffMin,
    );
  });
});

// ---- Fights in a real match ----

function duel(): MatchSim {
  const s = new MatchSim(1234, 99);
  s.addPlayer('a', 'walther');
  s.addPlayer('b', 'ginger');
  s.floorItems = [];
  // Both in the middle room of the ground floor, 3 m apart, A facing B.
  const r = s.building.rooms[roomIndex(1, 0, 0)]!.bounds;
  const c = { x: (r.min.x + r.max.x) / 2, y: r.min.y, z: (r.min.z + r.max.z) / 2 };
  put(s, 'a', { ...c, x: c.x - 1.5 }, { ...c, x: c.x + 1.5 });
  put(s, 'b', { ...c, x: c.x + 1.5 }, { ...c, x: c.x - 1.5 });
  return s;
}

function put(s: MatchSim, id: string, pos: Vec3, lookAt: Vec3): void {
  const p = s.players.get(id)!;
  const yaw = Math.atan2(-(lookAt.x - pos.x), -(lookAt.z - pos.z));
  p.state = { ...p.state, pos, yaw };
  p.history = [{ tick: s.tick, pos }];
}

let seq = 0;
function fire(s: MatchSim, id: string, held = true): void {
  const p = s.players.get(id)!;
  s.applyInput(
    id,
    sanitizeInput({ seq: ++seq, yaw: p.state.yaw, buttons: held ? BUTTON.fire : 0 }),
  );
}

/** Holds fire for n seconds of input. */
function holdFire(s: MatchSim, id: string, seconds: number): void {
  for (let i = 0; i < seconds * TUNING.net.moveStepHz; i++) {
    fire(s, id);
    if (i % 2 === 1) s.step();
  }
}

describe('combat', () => {
  it('fists hurt, with a cooldown between punches', () => {
    const s = duel();
    put(s, 'a', s.players.get('a')!.state.pos, s.players.get('b')!.state.pos);
    // Step closer for melee.
    const b = s.players.get('b')!.state.pos;
    put(s, 'a', { ...b, x: b.x - 1 }, b);
    fire(s, 'a');
    fire(s, 'a');
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp - WEAPONS.fists.damage);
    const ev = s.snapshotFor('b')!.events;
    expect(ev.some((e) => e.t === 'hurt')).toBe(true);
  });

  it('a revolver shot hits for 35 and uses a round', () => {
    const s = duel();
    const gun = s.giveItem('a', { kind: 'revolver', uses: 6 })!;
    s.equip('a', gun.id);
    fire(s, 'a');
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp - WEAPONS.revolver.damage);
    expect(gun.uses).toBe(5);
    expect(s.snapshotFor('a')!.events.some((e) => e.t === 'hitConfirm')).toBe(true);
  });

  it('walls stop bullets', () => {
    const s = duel();
    const gun = s.giveItem('a', { kind: 'revolver', uses: 6 })!;
    s.equip('a', gun.id);
    // B in the next room over, behind a closed door or wall.
    const r = s.building.rooms[roomIndex(2, 0, 0)]!.bounds;
    const a = s.players.get('a')!.state.pos;
    put(s, 'b', { x: r.min.x + 2, y: r.min.y, z: a.z + 2.5 }, { x: a.x, y: 0, z: a.z });
    put(s, 'a', a, s.players.get('b')!.state.pos);
    fire(s, 'a');
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp);
  });

  it('runs dry, then reloads from an ammo box', () => {
    const s = duel();
    const gun = s.giveItem('a', { kind: 'handgun', uses: 1 })!;
    s.giveItem('a', { kind: 'ammo' });
    s.equip('a', gun.id);
    holdFire(s, 'a', 3);
    expect(s.players.get('a')!.inventory.some((i) => i.kind === 'ammo')).toBe(false);
    expect(gun.uses).toBeGreaterThan(0);
    expect(gun.uses).toBeLessThan(12);
  });

  it('kills, drops a bag of everything carried, and respawns after 10 s', () => {
    const s = duel();
    const shotgun = s.giveItem('a', { kind: 'shotgun', uses: 6 })!;
    s.equip('a', shotgun.id);
    s.giveItem('b', { kind: 'key', uses: 3 });
    s.giveItem('b', { kind: 'pipe' });
    const deathPlace = { ...s.players.get('b')!.state.pos };
    let shots = 0;
    while (!s.players.get('b')!.dead && shots < 20) {
      holdFire(s, 'a', WEAPONS.shotgun.cooldown);
      shots++;
    }
    const b = s.players.get('b')!;
    expect(b.dead).toBe(true);
    expect(b.inventory).toEqual([]);
    expect(s.bags).toHaveLength(1);
    expect(s.bags[0]!.pos).toEqual(deathPlace);
    expect(s.bags[0]!.items.map((i) => i.kind).sort()).toEqual(['key', 'pipe']);
    expect(s.snapshotFor('a')!.events.some((e) => e.t === 'killed')).toBe(true);
    expect(s.snapshotFor('a')!.bags).toHaveLength(1);
    // Dead players don't move.
    const before = { ...b.state.pos };
    s.applyInput('b', sanitizeInput({ seq: 99999, moveZ: 1 }));
    expect(b.state.pos).toEqual(before);
    for (let i = 0; i < TUNING.combat.respawnSeconds * TUNING.net.tickHz + 1; i++) s.step();
    expect(b.dead).toBe(false);
    expect(b.hp).toBe(TUNING.combat.maxHp);
    expect(roomAt(b.state.pos)).not.toBe(roomAt(s.players.get('a')!.state.pos));
  });

  it('the killer can loot the bag', () => {
    const s = duel();
    const gun = s.giveItem('a', { kind: 'revolver', uses: 6 })!;
    s.equip('a', gun.id);
    s.giveItem('b', { kind: 'key', uses: 3 });
    s.players.get('b')!.hp = 10;
    fire(s, 'a');
    expect(s.players.get('b')!.dead).toBe(true);
    const bag = s.bags[0]!;
    put(s, 'a', { ...bag.pos, x: bag.pos.x - 1 }, bag.pos);
    s.use('a');
    expect(s.players.get('a')!.busy).not.toBeNull();
    for (let i = 0; i < TUNING.items.searchTime * TUNING.net.tickHz + 1; i++) s.step();
    expect(s.players.get('a')!.inventory.some((i) => i.kind === 'key')).toBe(true);
    expect(s.bags).toHaveLength(0);
  });

  it('lag compensation: a shot at where the target was on screen still lands', () => {
    const s = duel();
    const gun = s.giveItem('a', { kind: 'revolver', uses: 6 })!;
    s.equip('a', gun.id);
    const b = s.players.get('b')!;
    const was = { ...b.state.pos };
    for (let i = 0; i < 6; i++) s.step(); // history at the old spot
    const viewTick = s.tick - 3;
    // B has since stepped 1.5 m to the side, out of A's line of fire.
    b.state = { ...b.state, pos: { ...was, z: was.z + 1.5 } };
    s.step();
    const p = s.players.get('a')!;
    s.applyInput(
      'a',
      sanitizeInput({ seq: ++seq, yaw: p.state.yaw, buttons: BUTTON.fire, viewTick }),
    );
    expect(b.hp).toBe(TUNING.combat.maxHp - WEAPONS.revolver.damage);
  });

  it('gunshots are heard two rooms away but not across the building', () => {
    const s = duel();
    const gun = s.giveItem('a', { kind: 'handgun', uses: 12 })!;
    s.equip('a', gun.id);
    const far = s.building.rooms[roomIndex(2, 0, 2)]!.bounds;
    put(s, 'b', { x: far.min.x + 2, y: far.min.y, z: far.min.z + 2 }, { x: 0, y: 0, z: 0 });
    fire(s, 'a');
    expect(s.snapshotFor('b')!.events.filter((e) => e.t === 'sound')).toEqual([]);
    const near = s.building.rooms[roomIndex(2, 0, 0)]!.bounds;
    put(s, 'b', { x: near.min.x + 2, y: near.min.y, z: near.min.z + 2 }, { x: 0, y: 0, z: 0 });
    holdFire(s, 'a', 1);
    expect(s.snapshotFor('b')!.events.some((e) => e.t === 'sound' && e.sound === 'gunshot')).toBe(
      true,
    );
  });
});

describe('vertical aim', () => {
  it('a 3D ray hits a cylinder only where it passes through its height', () => {
    const feet = { x: 5, y: 0, z: 0 };
    const o = { x: 0, y: 1.5, z: 0 };
    const level = rayHitsCylinder3(o, { x: 1, y: 0, z: 0 }, feet, 0.5, 1.7);
    expect(level).toBeCloseTo(4.5);
    const up = Math.sin(0.5);
    expect(rayHitsCylinder3(o, { x: Math.cos(0.5), y: up, z: 0 }, feet, 0.5, 1.7)).toBeNull();
    const down = { x: Math.cos(0.25), y: -Math.sin(0.25), z: 0 };
    expect(rayHitsCylinder3(o, down, feet, 0.5, 1.7)).not.toBeNull();
    // Straight down onto someone standing below.
    expect(
      rayHitsCylinder3({ x: 5, y: 3, z: 0 }, { x: 0, y: -1, z: 0 }, feet, 0.5, 1.7),
    ).toBeCloseTo(1.3);
  });

  it('aiming high over a target misses it', () => {
    const s = duel();
    const gun = s.giveItem('a', { kind: 'revolver', uses: 6 })!;
    s.equip('a', gun.id);
    const p = s.players.get('a')!;
    s.applyInput(
      'a',
      sanitizeInput({ seq: ++seq, yaw: p.state.yaw, pitch: 1.0, buttons: BUTTON.fire }),
    );
    expect(s.players.get('b')!.hp).toBe(TUNING.combat.maxHp);
  });
});
