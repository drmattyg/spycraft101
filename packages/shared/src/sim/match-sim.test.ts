import { describe, expect, it } from 'vitest';
import { TUNING } from '../content/tuning.ts';
import { doorsOfRoom, roomAt, roomIndex, type DoorInfo } from '../world/building.ts';
import { MatchSim } from './match-sim.ts';
import type { Vec3 } from '../util/math.ts';

const SEED = 1234;

function sim(itemSeed = 99): MatchSim {
  const s = new MatchSim(SEED, itemSeed);
  s.addPlayer('a', 'walther');
  s.addPlayer('b', 'ginger');
  return s;
}

function place(s: MatchSim, id: string, pos: Vec3, lookAt?: Vec3): void {
  const p = s.players.get(id)!;
  const yaw = lookAt ? Math.atan2(-(lookAt.x - pos.x), -(lookAt.z - pos.z)) : p.state.yaw;
  p.state = { ...p.state, pos: { ...pos }, yaw };
}

function inRoom(s: MatchSim, id: string, room: number): void {
  const r = s.building.rooms[room]!;
  place(s, id, { x: r.bounds.min.x + 2, y: r.bounds.min.y, z: r.bounds.min.z + 2 });
}

const centre = (d: DoorInfo): Vec3 => ({
  x: (d.box.min.x + d.box.max.x) / 2,
  y: d.box.min.y,
  z: (d.box.min.z + d.box.max.z) / 2,
});

/** Stands 1 m from the door on the given side, facing it. */
function atDoor(s: MatchSim, id: string, d: DoorInfo, side: 'a' | 'b'): void {
  const c = centre(d);
  const room = s.building.rooms[side === 'a' ? d.a : d.b]!.bounds;
  const rc = { x: (room.min.x + room.max.x) / 2, z: (room.min.z + room.max.z) / 2 };
  const dir =
    d.along === 'x' ? { x: 0, z: Math.sign(rc.z - c.z) } : { x: Math.sign(rc.x - c.x), z: 0 };
  place(s, id, { x: c.x + dir.x, y: c.y, z: c.z + dir.z }, c);
}

function runSeconds(s: MatchSim, seconds: number): void {
  for (let i = 0; i < seconds * TUNING.net.tickHz + 1; i++) s.step();
}

describe('visibility filter', () => {
  it('shows an opponent in the same room', () => {
    const s = sim();
    inRoom(s, 'a', 0);
    inRoom(s, 'b', 0);
    expect(s.snapshotFor('a')!.others.map((o) => o.id)).toEqual(['b']);
  });

  it('hides an opponent behind a closed door and shows them once it opens', () => {
    const s = sim();
    const door = doorsOfRoom(s.building, 0)[0]!;
    inRoom(s, 'a', door.a);
    inRoom(s, 'b', door.b);
    expect(s.snapshotFor('a')!.others).toEqual([]);
    s.setDoorOpen(door, true);
    expect(s.snapshotFor('a')!.others.map((o) => o.id)).toEqual(['b']);
  });

  it('hides an opponent two rooms away even with every door open', () => {
    const s = sim();
    for (const d of s.building.doors) s.setDoorOpen(d, true);
    inRoom(s, 'a', roomIndex(0, 0, 0));
    inRoom(s, 'b', roomIndex(2, 0, 0));
    expect(s.snapshotFor('a')!.others).toEqual([]);
  });

  it('only sends door states for your own room', () => {
    const s = sim();
    inRoom(s, 'a', 4);
    const ids = s
      .snapshotFor('a')!
      .doors.map((d) => d.id)
      .sort();
    expect(ids).toEqual(
      doorsOfRoom(s.building, 4)
        .map((d) => d.id)
        .sort(),
    );
  });

  it('never sends container contents or floor items out of sight', () => {
    const s = sim();
    inRoom(s, 'a', 0);
    const snap = s.snapshotFor('a')!;
    const visible = s.roomsSeenFrom(0);
    for (const f of snap.floorItems) {
      const item = s.floorItems.find((x) => x.item.id === f.id)!;
      expect(visible.has(item.room)).toBe(true);
    }
    expect(JSON.stringify(snap)).not.toContain('containers');
  });
});

describe('items', () => {
  it('places the same items for the same secret seed, and differently for another', () => {
    const a = new MatchSim(SEED, 5);
    const b = new MatchSim(SEED, 5);
    const c = new MatchSim(SEED, 6);
    expect([...a.containers]).toEqual([...b.containers]);
    expect(JSON.stringify([...a.containers, a.floorItems])).not.toEqual(
      JSON.stringify([...c.containers, c.floorItems]),
    );
  });

  it('never starts a spawn room locked in', () => {
    for (let itemSeed = 1; itemSeed < 200; itemSeed++) {
      const s = new MatchSim(SEED, itemSeed);
      for (const sp of s.building.spawns) {
        for (const d of doorsOfRoom(s.building, roomAt(sp))) {
          expect(s.doors[d.id]!.locked).toBe(false);
        }
      }
    }
  });

  it('opening a container is instant; items show to anyone in view and are taken one by one', () => {
    let s = sim();
    let entry = [...s.containers].find(
      ([id, items]) => s.building.furniture[id]!.kind !== 'painting' && items.length >= 2,
    );
    for (let seed = 1; !entry; seed++) {
      s = sim(seed);
      entry = [...s.containers].find(
        ([id, items]) => s.building.furniture[id]!.kind !== 'painting' && items.length >= 2,
      );
    }
    const [fid, items] = entry;
    const ids = items.map((i) => i.id);
    const f = s.building.furniture[fid]!;
    const c = {
      x: (f.box.min.x + f.box.max.x) / 2,
      y: f.box.min.y,
      z: (f.box.min.z + f.box.max.z) / 2,
    };
    const fwd = { x: -Math.sin(f.facing), z: -Math.cos(f.facing) };
    const depth = Math.max(f.box.max.x - f.box.min.x, f.box.max.z - f.box.min.z) / 2;
    const y = s.building.rooms[f.room]!.bounds.min.y;
    place(s, 'a', { x: c.x + fwd.x * (depth + 0.8), y, z: c.z + fwd.z * (depth + 0.8) }, c);
    // B is elsewhere and sees nothing of it.
    inRoom(s, 'b', f.room === 0 ? 8 : 0);
    expect(s.snapshotFor('a')!.openContainers).toEqual([]);
    s.use('a');
    expect(s.players.get('a')!.busy).toBeNull();
    expect(s.players.get('a')!.inventory).toEqual([]);
    const open = s.snapshotFor('a')!.openContainers;
    expect(open).toEqual([
      { furnitureId: fid, items: items.map((i) => ({ id: i.id, kind: i.kind })) },
    ]);
    expect(s.snapshotFor('b')!.openContainers).toEqual([]);
    // Each E takes one item.
    s.use('a');
    expect(s.players.get('a')!.inventory).toHaveLength(1);
    while (s.players.get('a')!.inventory.length < ids.length) s.use('a');
    expect(
      s.players
        .get('a')!
        .inventory.map((i) => i.id)
        .sort(),
    ).toEqual([...ids].sort());
    // Still open, now empty.
    expect(s.snapshotFor('a')!.openContainers).toEqual([{ furnitureId: fid, items: [] }]);
    s.use('a');
    expect(s.players.get('a')!.inventory).toHaveLength(ids.length);
  });

  it('shows the room of every mcguffin, and who carries one', () => {
    const s = sim();
    const m = s.snapshotFor('a')!.mcguffins;
    expect(m).toHaveLength(4);
    for (const x of m) expect(x.room).not.toBeNull();
    s.giveItem('b', { kind: 'gizmo' });
    const gizmo = s.snapshotFor('a')!.mcguffins.filter((x) => x.kind === 'gizmo');
    expect(gizmo.some((x) => x.holder === 'opponent' && x.room === null)).toBe(true);
  });

  it('picks up an item on the floor', () => {
    let seed = 1;
    while (new MatchSim(SEED, seed).floorItems.length === 0) seed++;
    const s = sim(seed);
    const fi = s.floorItems[0]!;
    place(s, 'a', { x: fi.pos.x + 1, y: fi.pos.y, z: fi.pos.z }, fi.pos);
    s.use('a');
    expect(s.players.get('a')!.inventory.map((i) => i.id)).toEqual([fi.item.id]);
    expect(s.floorItems.find((x) => x.item.id === fi.item.id)).toBeUndefined();
  });
});

describe('keys, locks and kicking', () => {
  // A seed whose door 0 starts unlocked.
  function unlockedSim(): { s: MatchSim; door: DoorInfo } {
    for (let itemSeed = 1; ; itemSeed++) {
      const s = sim(itemSeed);
      const door = s.building.doors[0]!;
      if (!s.doors[door.id]!.locked) return { s, door };
    }
  }

  it('locks you out: a key locks a closed door, the other side cannot open it', () => {
    const { s, door } = unlockedSim();
    s.giveItem('a', { kind: 'key', uses: 3 });
    atDoor(s, 'a', door, 'a');
    s.useKey('a');
    expect(s.doors[door.id]!.locked).toBe(true);
    expect(s.players.get('a')!.inventory[0]!.uses).toBe(2);
    atDoor(s, 'b', door, 'b');
    s.use('b');
    // Not opened; B starts kicking instead.
    expect(s.doors[door.id]!.open).toBe(false);
    expect(s.players.get('b')!.busy?.kind).toBe('kick');
  });

  it('cannot lock an open door, and a key breaks after 3 uses', () => {
    const { s, door } = unlockedSim();
    s.giveItem('a', { kind: 'key', uses: 3 });
    atDoor(s, 'a', door, 'a');
    s.setDoorOpen(door, true);
    s.useKey('a');
    expect(s.doors[door.id]!.locked).toBe(false);
    s.setDoorOpen(door, false);
    s.useKey('a');
    s.useKey('a');
    s.useKey('a');
    expect(s.doors[door.id]!.locked).toBe(true);
    expect(s.players.get('a')!.inventory).toEqual([]);
  });

  it('kicking eventually smashes a locked door, loudly, and it stays open', () => {
    const { s, door } = unlockedSim();
    s.doors[door.id]!.locked = true;
    atDoor(s, 'b', door, 'b');
    let kicks = 0;
    while (!s.doors[door.id]!.broken && kicks < 50) {
      s.use('b');
      runSeconds(s, TUNING.items.kickTime);
      kicks++;
    }
    expect(s.doors[door.id]!.broken).toBe(true);
    expect(s.doors[door.id]!.locked).toBe(false);
    // A heard every kick, wherever they are.
    const heard = s.snapshotFor('a')!.events.filter((e) => e.t === 'sound');
    expect(heard).toHaveLength(kicks);
    expect(heard.at(-1)).toMatchObject({ sound: 'doorBreak' });
    // Smashed doors can't be closed or locked.
    s.use('b');
    expect(s.doors[door.id]!.open).toBe(true);
    s.giveItem('b', { kind: 'key', uses: 3 });
    s.useKey('b');
    expect(s.doors[door.id]!.locked).toBe(false);
    // And B can walk through: the doorway is no longer solid.
    expect(s.collision.overlap(centre(door), TUNING.player.radius, TUNING.player.height)).toBe(
      false,
    );
  });

  it('kick outcomes are deterministic for the same seeds', () => {
    const run = () => {
      const { s, door } = unlockedSim();
      s.doors[door.id]!.locked = true;
      atDoor(s, 'b', door, 'b');
      let kicks = 0;
      while (!s.doors[door.id]!.broken) {
        s.use('b');
        runSeconds(s, TUNING.items.kickTime);
        kicks++;
      }
      return kicks;
    };
    expect(run()).toBe(run());
  });
});
