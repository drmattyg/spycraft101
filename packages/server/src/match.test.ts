import { afterEach, describe, expect, it } from 'vitest';
import {
  MCGUFFINS,
  ROOF_Y,
  TUNING,
  makeItem,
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

let match: Match;
const seeds = () => ({ seed: 555, itemSeed: 556 });
afterEach(() => match?.close());

function started(): { a: FakeLink; b: FakeLink } {
  match = new Match('TEST', false, 1234, 99, 0, seeds, () => {});
  const a = new FakeLink('a');
  const b = new FakeLink('b');
  match.add(a, 'walther');
  match.add(b, 'ginger');
  match.setReady('a');
  match.setReady('b');
  return { a, b };
}

describe('Match', () => {
  it('starts when both are ready and sends snapshots', () => {
    const { a } = started();
    expect(a.sent.find((m) => m.t === 'matchStart')).toMatchObject({ seed: 1234 });
    for (let i = 0; i < 3; i++) match.step();
    expect(a.lastSnapshot()).toBeDefined();
  });

  it('keeps a dropped player in the match until they rejoin', () => {
    started();
    match.disconnect('a');
    expect(match.isDisconnected('a')).toBe(true);
    const relink = new FakeLink('a');
    expect(match.reconnect('a', relink)).toBe(true);
    expect(relink.sent[0]).toMatchObject({ t: 'matchStart', seed: 1234 });
    expect(TUNING.net.reconnectGraceMs).toBeGreaterThan(0);
  });

  it('removes a player who leaves the lobby', () => {
    match = new Match('TEST', false, 1, 2, 0, seeds, () => {});
    match.add(new FakeLink('a'), 'walther');
    match.disconnect('a');
    expect(match.players.size).toBe(0);
  });

  it('ends when someone escapes, then restarts on a new building once both ask', () => {
    const { a, b } = started();
    const sim = match.sim!;
    for (const k of MCGUFFINS) sim.giveItem('a', makeItem(0, k));
    const h = sim.building.helipad;
    const pa = sim.players.get('a')!;
    pa.state = {
      ...pa.state,
      pos: { x: (h.min.x + h.max.x) / 2, y: ROOF_Y, z: (h.min.z + h.max.z) / 2 },
    };
    match.step();
    expect(match.phase).toBe('ended');
    const end = b.sent.find((m) => m.t === 'matchEnd');
    expect(end).toMatchObject({ winner: 'a', reason: 'escaped' });
    match.rematch('a');
    expect(match.phase).toBe('ended');
    expect(b.sent.at(-1)).toMatchObject({ t: 'matchEnd', rematch: ['a'] });
    match.rematch('b');
    expect(match.phase).toBe('playing');
    expect(a.sent.at(-1)).toMatchObject({ t: 'matchStart', seed: 555 });
    expect(match.sim!.result).toBeNull();
  });
});
