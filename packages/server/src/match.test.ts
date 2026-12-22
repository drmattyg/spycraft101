import { afterEach, describe, expect, it, vi } from 'vitest';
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

  it('a bug in one match stops only that match and tells its players', () => {
    let closed = 0;
    match = new Match('BUGS', false, 1234, 99, 0, seeds, () => closed++);
    const a = new FakeLink('a');
    const b = new FakeLink('b');
    match.add(a, 'walther');
    match.add(b, 'ginger');
    match.setReady('a');
    match.setReady('b');
    match.sim!.step = () => {
      throw new Error('boom');
    };
    const err = console.error;
    console.error = () => {};
    try {
      expect(() => match.step()).not.toThrow();
    } finally {
      console.error = err;
    }
    expect(match.phase).toBe('closed');
    expect(closed).toBe(1);
    expect(a.sent.at(-1)).toMatchObject({ t: 'error' });
  });

  it('closes a lobby or results screen left idle', () => {
    vi.useFakeTimers();
    try {
      let closed = 0;
      match = new Match('IDLE', false, 1, 2, 0, seeds, () => closed++);
      const a = new FakeLink('a');
      match.add(a, 'walther');
      vi.advanceTimersByTime(TUNING.net.lobbyIdleMs + 1);
      expect(match.phase).toBe('closed');
      expect(closed).toBe(1);
      expect(a.sent.at(-1)).toMatchObject({ t: 'error' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a draining server finishes the match but offers no rematch', () => {
    const { a, b } = started();
    match.draining = true;
    let ended = 0;
    match.onEnd = () => ended++;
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
    expect(ended).toBe(1);
    match.rematch('a');
    match.rematch('b');
    expect(match.phase).toBe('ended');
    expect(a.sent.some((m) => m.t === 'matchStart' && m.seed === 555)).toBe(false);
    expect(b.sent.at(-1)).toMatchObject({ t: 'matchEnd' });
  });
});
