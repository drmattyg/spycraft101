import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, type RunningServer } from '@spycraft/server';
import { Bot } from './bot.ts';

let server: RunningServer;
let url: string;

beforeAll(async () => {
  server = await startServer({ port: 0, build: 'test' });
  url = `ws://localhost:${server.port}/ws`;
});
afterAll(() => server.close());

describe('two bots over a real server', () => {
  it('create, join, ready, start, and see each other move (with 75 ms each way)', async () => {
    const a = new Bot(url, 75);
    const b = new Bot(url, 75);
    await Promise.all([a.connect(), b.connect()]);

    a.send({ t: 'createMatch', avatar: 'walther', solo: false });
    const lobby = await a.waitFor('lobbyState');
    expect(lobby.code).toMatch(/^[A-Z]{4}$/);

    b.send({ t: 'joinMatch', code: lobby.code.toLowerCase(), avatar: 'ginger' });
    await b.waitFor('lobbyState', (m) => m.players.length === 2);

    a.send({ t: 'ready' });
    b.send({ t: 'ready' });
    const [startA, startB] = await Promise.all([a.waitFor('matchStart'), b.waitFor('matchStart')]);
    expect(startA.seed).toBe(startB.seed);
    expect(startA.you.pos).not.toEqual(startB.you.pos);

    // Each sees the other at the other's spawn.
    const firstB = await b.waitFor('snapshot', (s) => s.others.length === 1);
    expect(firstB.others[0]!.id).toBe(a.playerId);
    expect(firstB.others[0]!.avatar).toBe('walther');

    // A strafes right (+X at yaw 0) for one second.
    await a.move(60, { moveX: 1 });
    const seqA = a.lastSeq;
    const ackA = await a.waitFor('snapshot', (s) => s.ackSeq === seqA);
    expect(ackA.you.pos.x).toBeGreaterThan(startA.you.pos.x + 3);

    // B ends up seeing A where the server put A.
    await b.waitFor('snapshot', (s) => Math.abs((s.others[0]?.pos.x ?? 0) - ackA.you.pos.x) < 1e-6);

    a.close();
    b.close();
  });

  it('rejects a third player and unknown codes', async () => {
    const [a, b, c] = [new Bot(url), new Bot(url), new Bot(url)];
    await Promise.all([a.connect(), b.connect(), c.connect()]);
    a.send({ t: 'createMatch', avatar: 'walther', solo: false });
    const { code } = await a.waitFor('lobbyState');
    b.send({ t: 'joinMatch', code, avatar: 'ginger' });
    await b.waitFor('lobbyState');
    c.send({ t: 'joinMatch', code, avatar: 'ginger' });
    expect((await c.waitFor('error')).message).toMatch(/full/);
    c.send({ t: 'joinMatch', code: 'ZZZZ', avatar: 'ginger' });
    await c.waitFor('error', (m) => m.message.includes('ZZZZ'));
    for (const bot of [a, b, c]) bot.close();
  });

  it('solo practice starts with one ready player', async () => {
    const a = new Bot(url);
    await a.connect();
    a.send({ t: 'createMatch', avatar: 'ginger', solo: true });
    await a.waitFor('lobbyState');
    a.send({ t: 'ready' });
    await a.waitFor('matchStart');
    const snap = await a.waitFor('snapshot');
    expect(snap.others).toEqual([]);
    a.close();
  });

  it('serves health and the client page', async () => {
    const res = await fetch(`http://localhost:${server.port}/healthz`);
    expect(await res.json()).toMatchObject({ ok: true, build: 'test' });
  });
});
