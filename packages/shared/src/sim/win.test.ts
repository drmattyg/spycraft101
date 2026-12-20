import { describe, expect, it } from 'vitest';
import { MCGUFFINS, isMcguffin, type ItemKind } from '../content/items.ts';
import { TUNING } from '../content/tuning.ts';
import { ROOF_Y, ROOF_INDEX, roomAt } from '../world/building.ts';
import { makeItem } from './items.ts';
import { MatchSim } from './match-sim.ts';

function match(timerSeconds?: number): MatchSim {
  const s = new MatchSim(77, 78, timerSeconds ? { timerSeconds } : {});
  s.addPlayer('a', 'walther');
  s.addPlayer('b', 'ginger');
  return s;
}

function give(s: MatchSim, id: string, kinds: readonly ItemKind[]): void {
  for (const k of kinds) s.giveItem(id, makeItem(0, k));
}

function toPad(s: MatchSim, id: string): void {
  const h = s.building.helipad;
  const p = s.players.get(id)!;
  p.state = {
    ...p.state,
    pos: { x: (h.min.x + h.max.x) / 2, y: ROOF_Y, z: (h.min.z + h.max.z) / 2 },
  };
}

describe('mcguffin placement', () => {
  it('hides all four in different rooms, never on a spawn floor', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = new MatchSim(seed, seed * 31);
      const rooms = new Map<ItemKind, number>();
      for (const [fid, items] of s.containers)
        for (const i of items)
          if (isMcguffin(i.kind)) rooms.set(i.kind, s.building.furniture[fid]!.room);
      for (const f of s.floorItems) if (isMcguffin(f.item.kind)) rooms.set(f.item.kind, f.room);
      expect([...rooms.keys()].sort()).toEqual([...MCGUFFINS].sort());
      expect(new Set(rooms.values()).size).toBe(4);
      const spawnFloors = s.building.spawns.map((p) => s.building.rooms[roomAt(p)]!.floor);
      for (const r of rooms.values()) expect(spawnFloors).not.toContain(s.building.rooms[r]!.floor);
    }
  });
});

describe('helipad', () => {
  it('is on the roof, clear of the roof hatch', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = new MatchSim(seed, seed);
      const h = s.building.helipad;
      const c = { x: (h.min.x + h.max.x) / 2, y: ROOF_Y, z: (h.min.z + h.max.z) / 2 };
      expect(roomAt(c)).toBe(ROOF_INDEX);
      const hatch = s.building.ladders.find((l) => l.to === ROOF_INDEX)!.hatch;
      const overlap =
        hatch.min.x < h.max.x &&
        hatch.max.x > h.min.x &&
        hatch.min.z < h.max.z &&
        hatch.max.z > h.min.z;
      expect(overlap).toBe(false);
    }
  });
});

describe('winning', () => {
  it('boarding with all four mcguffins wins', () => {
    const s = match();
    give(s, 'a', MCGUFFINS);
    toPad(s, 'a');
    s.step();
    expect(s.result).toEqual({ winner: 'a', reason: 'escaped' });
    const tick = s.tick;
    s.step();
    expect(s.tick).toBe(tick);
  });

  it('the pilot waits without all four, and says so once', () => {
    const s = match();
    give(s, 'a', MCGUFFINS.slice(0, 3));
    toPad(s, 'a');
    s.step();
    s.step();
    expect(s.result).toBeNull();
    const notes = s
      .snapshotFor('a')!
      .events.filter((e) => e.t === 'message' && e.text.includes('pilot'));
    expect(notes).toHaveLength(1);
  });

  it('at the timer, most mcguffins wins', () => {
    const s = match(2);
    give(s, 'b', MCGUFFINS.slice(0, 2));
    give(s, 'a', MCGUFFINS.slice(2, 3));
    expect(s.snapshotFor('a')!.timeLeft).toBeCloseTo(2);
    for (let i = 0; i < 2 * TUNING.net.tickHz - 1; i++) s.step();
    expect(s.result).toBeNull();
    s.step();
    expect(s.result).toEqual({ winner: 'b', reason: 'time' });
  });

  it('a tie at the timer is a draw', () => {
    const s = match(1);
    for (let i = 0; i < TUNING.net.tickHz; i++) s.step();
    expect(s.result).toEqual({ winner: null, reason: 'time' });
  });

  it('without a timer the match never times out', () => {
    const s = match();
    for (let i = 0; i < 100; i++) s.step();
    expect(s.result).toBeNull();
    expect(s.snapshotFor('a')!.timeLeft).toBeNull();
  });
});
