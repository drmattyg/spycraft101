import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import type { ItemKind } from '../content/items.ts';
import { roomAt, roomIndex } from '../world/building.ts';
import { makeItem } from './items.ts';
import { MatchSim } from './match-sim.ts';

/** A alone in the middle ground-floor room with a full bag, an item on the floor in front. */
function fullBag(kind: ItemKind): MatchSim {
  const s = new MatchSim(1234, 99);
  s.addPlayer('a', 'walther');
  s.floorItems = [];
  const p = s.players.get('a')!;
  p.inventory = [];
  for (let i = 0; i < TUNING.items.bagSize; i++) s.giveItem('a', makeItem(0, 'trapUpgrade'));
  const r = s.building.rooms[roomIndex(1, 0, 0)]!.bounds;
  const pos = { x: (r.min.x + r.max.x) / 2, y: r.min.y, z: (r.min.z + r.max.z) / 2 };
  p.state = { ...p.state, pos, yaw: -Math.PI / 2, pitch: -0.9 };
  const at = { ...pos, x: pos.x + 0.8 };
  s.floorItems.push({ item: makeItem(900, kind), pos: at, room: roomAt(at) });
  return s;
}

describe('a full bag', () => {
  it('refuses ordinary items', () => {
    const s = fullBag('scanner');
    s.use('a');
    expect(s.players.get('a')!.inventory.some((i) => i.kind === 'scanner')).toBe(false);
  });

  it('always has room for a mcguffin', () => {
    const s = fullBag('gizmo');
    s.use('a');
    expect(s.players.get('a')!.inventory.some((i) => i.kind === 'gizmo')).toBe(true);
    expect(s.snapshotFor('a')!.mcguffins.find((m) => m.kind === 'gizmo')).toEqual({
      kind: 'gizmo',
      room: null,
      holder: 'you',
    });
  });
});

describe('mcguffin detector', () => {
  it('reads only with the detector, and points at the nearest loose mcguffin', () => {
    const s = new MatchSim(1234, 99);
    s.addPlayer('a', 'walther');
    const p = s.players.get('a')!;
    p.inventory = [];
    expect(s.snapshotFor('a')!.me.detector).toBeNull();
    s.giveItem('a', makeItem(0, 'mcguffinDetector'));
    // Put a mcguffin on the floor 3 m straight ahead (-z), the others far away in a bag.
    const at = { ...p.state.pos, z: p.state.pos.z - 3 };
    s.floorItems = [{ item: makeItem(901, 'gizmo'), pos: at, room: roomAt(at) }];
    for (const items of s.containers.values())
      for (let i = items.length - 1; i >= 0; i--)
        if (items[i]!.kind === 'gizmo') items.splice(i, 1);
    const d = s.snapshotFor('a')!.me.detector!;
    expect(d.dist).toBeCloseTo(3);
    expect(d.yaw).toBeCloseTo(0);
    expect(d.floors).toBe(0);
  });

  it('reads nothing once no mcguffin is loose', () => {
    const s = new MatchSim(1234, 99);
    s.addPlayer('a', 'walther');
    s.floorItems = [];
    for (const items of s.containers.values()) items.length = 0;
    s.giveItem('a', makeItem(0, 'mcguffinDetector'));
    expect(s.snapshotFor('a')!.me.detector).toBeNull();
  });
});

describe('a spy leaving the match', () => {
  it('leaves what they carried behind in a bag', () => {
    const s = new MatchSim(1234, 99);
    s.addPlayer('a', 'walther');
    s.addPlayer('b', 'ginger');
    s.giveItem('a', makeItem(0, 'gizmo'));
    const before = s.bags.length;
    s.removePlayer('a');
    expect(s.players.has('a')).toBe(false);
    expect(s.bags.length).toBe(before + 1);
    expect(s.bags.at(-1)!.items.some((i) => i.kind === 'gizmo')).toBe(true);
  });

  it('starts six spies in six different ground-floor rooms', () => {
    const s = new MatchSim(1234, 99);
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    ids.forEach((id) => s.addPlayer(id, 'walther'));
    const rooms = ids.map((id) => roomAt(s.players.get(id)!.state.pos));
    expect(new Set(rooms).size).toBe(6);
    for (const r of rooms) expect(s.building.rooms[r]!.floor).toBe(0);
  });
});
