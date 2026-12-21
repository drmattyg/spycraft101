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
  for (let i = 0; i < TUNING.items.bagSize; i++) s.giveItem('a', makeItem(0, 'string'));
  const r = s.building.rooms[roomIndex(1, 0, 0)]!.bounds;
  const pos = { x: (r.min.x + r.max.x) / 2, y: r.min.y, z: (r.min.z + r.max.z) / 2 };
  p.state = { ...p.state, pos, yaw: -Math.PI / 2, pitch: -0.9 };
  const at = { ...pos, x: pos.x + 0.8 };
  s.floorItems.push({ item: makeItem(900, kind), pos: at, room: roomAt(at) });
  return s;
}

describe('a full bag', () => {
  it('refuses ordinary items', () => {
    const s = fullBag('battery');
    s.use('a');
    expect(s.players.get('a')!.inventory.some((i) => i.kind === 'battery')).toBe(false);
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
