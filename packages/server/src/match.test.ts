import { afterEach, describe, expect, it } from 'vitest';
import {
  TUNING,
  doorsOfRoom,
  generateBuilding,
  roomIndex,
  type ServerMessage,
  type SnapshotMsg,
} from '@spycraft/shared';
import { Match, type PlayerLink } from './match.ts';

class FakeLink implements PlayerLink {
  sent: ServerMessage[] = [];
  constructor(readonly id: string) {}
  send(msg: ServerMessage): void {
    this.sent.push(msg);
  }
  lastSnapshot(): SnapshotMsg | undefined {
    return this.sent.filter((m): m is SnapshotMsg => m.t === 'snapshot').at(-1);
  }
}

const SEED = 1234;
let match: Match;

function started(): { a: FakeLink; b: FakeLink } {
  match = new Match('TEST', false, SEED, () => {});
  const a = new FakeLink('a');
  const b = new FakeLink('b');
  match.add(a, 'walther');
  match.add(b, 'ginger');
  match.setReady('a');
  match.setReady('b');
  return { a, b };
}

function placeIn(id: string, room: number): void {
  const r = generateBuilding(SEED).rooms[room]!;
  const p = match.players.get(id)!;
  p.state = {
    ...p.state,
    pos: { x: r.bounds.min.x + 2, y: r.bounds.min.y, z: r.bounds.min.z + 2 },
  };
}

function snapshotRound(): void {
  // Enough ticks for at least one snapshot.
  for (let i = 0; i < 3; i++) match.step();
}

afterEach(() => match?.close());

describe('visibility filter', () => {
  it('shows an opponent in the same room', () => {
    const { a } = started();
    placeIn('a', 0);
    placeIn('b', 0);
    snapshotRound();
    expect(a.lastSnapshot()!.others.map((o) => o.id)).toEqual(['b']);
  });

  it('hides an opponent behind a closed door and shows them once it opens', () => {
    const { a } = started();
    const building = generateBuilding(SEED);
    const door = doorsOfRoom(building, 0)[0]!;
    placeIn('a', door.a);
    placeIn('b', door.b);
    snapshotRound();
    expect(a.lastSnapshot()!.others).toEqual([]);
    match.doorOpen[door.id] = true;
    snapshotRound();
    expect(a.lastSnapshot()!.others.map((o) => o.id)).toEqual(['b']);
  });

  it('hides an opponent two rooms away', () => {
    const { a } = started();
    match.doorOpen.fill(true);
    placeIn('a', roomIndex(0, 0, 0));
    placeIn('b', roomIndex(2, 2, 0));
    snapshotRound();
    expect(a.lastSnapshot()!.others).toEqual([]);
  });

  it('only sends door states for your own room', () => {
    const { a } = started();
    placeIn('a', 4);
    snapshotRound();
    const ids = a
      .lastSnapshot()!
      .doors.map((d) => d.id)
      .sort();
    const expected = doorsOfRoom(generateBuilding(SEED), 4)
      .map((d) => d.id)
      .sort();
    expect(ids).toEqual(expected);
  });
});

describe('disconnects', () => {
  it('keeps a dropped player in the match until the grace period ends', () => {
    started();
    match.disconnect('a');
    expect(match.isDisconnected('a')).toBe(true);
    const relink = new FakeLink('a');
    expect(match.reconnect('a', relink)).toBe(true);
    expect(relink.sent[0]).toMatchObject({ t: 'matchStart', seed: SEED });
    expect(TUNING.net.reconnectGraceMs).toBeGreaterThan(0);
  });

  it('removes a player who leaves the lobby', () => {
    match = new Match('TEST', false, SEED, () => {});
    match.add(new FakeLink('a'), 'walther');
    match.disconnect('a');
    expect(match.players.size).toBe(0);
  });
});
