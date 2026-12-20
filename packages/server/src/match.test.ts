import { afterEach, describe, expect, it } from 'vitest';
import { TUNING, type ServerMessage, type SnapshotMsg } from '@spycraft/shared';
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
afterEach(() => match?.close());

function started(): { a: FakeLink; b: FakeLink } {
  match = new Match('TEST', false, 1234, 99, () => {});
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
    match = new Match('TEST', false, 1, 2, () => {});
    match.add(new FakeLink('a'), 'walther');
    match.disconnect('a');
    expect(match.players.size).toBe(0);
  });
});
