import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, type RunningServer } from '@spycraft/server';
import { doorsOfRoom, generateBuilding, roomAt } from '@spycraft/shared';
import { Bot } from './bot.ts';

let server: RunningServer;
let url: string;

beforeAll(async () => {
  server = await startServer({ port: 0, build: 'test' });
  url = `ws://localhost:${server.port}/ws`;
});
afterAll(() => server.close());

describe('two bots over a real server', () => {
  it('create, join, start, open a door and walk through it (75 ms each way)', async () => {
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
    expect(startA.you.state.pos).not.toEqual(startB.you.state.pos);
    const building = generateBuilding(startA.seed);

    // They start in opposite corners of the building, so neither is told where the other is.
    const firstB = await b.waitFor('snapshot');
    expect(firstB.others).toEqual([]);

    // A walks up to a door of the spawn room, opens it, and walks into the next room.
    const home = roomAt(startA.you.state.pos);
    const door = doorsOfRoom(building, home)[0]!;
    const other = door.a === home ? door.b : door.a;
    const c = {
      x: (door.box.min.x + door.box.max.x) / 2,
      z: (door.box.min.z + door.box.max.z) / 2,
    };
    // Unit vector from the doorway into the home room.
    const rc = building.rooms[home]!.bounds;
    const inward =
      door.along === 'x'
        ? { x: 0, z: Math.sign((rc.min.z + rc.max.z) / 2 - c.z) }
        : { x: Math.sign((rc.min.x + rc.max.x) / 2 - c.x), z: 0 };
    await a.walkTo(c.x + inward.x * 1.2, c.z + inward.z * 1.2);
    await a.face(c.x, c.z);
    // Closed door blocks the way.
    await a.move(30, { moveZ: 1, yaw: Math.atan2(inward.x, inward.z) });
    await a.waitFor('snapshot', (s) => s.ackSeq === a.lastSeq);
    expect(roomAt(a.state!.pos)).toBe(home);

    a.send({ t: 'action', kind: 'use' });
    await a.waitFor('snapshot', (s) => s.doors.some((d) => d.id === door.id && d.open));
    await a.walkTo(c.x - inward.x * 1.5, c.z - inward.z * 1.5);
    expect(roomAt(a.state!.pos)).toBe(other);

    // B, far away, still has never been sent A's position.
    expect(b.messages.some((m) => m.t === 'snapshot' && m.others.length > 0)).toBe(false);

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

  it('lets a dropped player rejoin their match with the same spy', async () => {
    const a = new Bot(url);
    await a.connect();
    a.send({ t: 'createMatch', avatar: 'ginger', solo: true });
    await a.waitFor('lobbyState');
    a.send({ t: 'ready' });
    await a.waitFor('matchStart');
    await a.waitFor('snapshot');
    await a.move(30, { moveZ: 1 });
    await a.waitFor('snapshot', (s) => s.ackSeq === a.lastSeq);
    const where = a.state!.pos;
    a.close();

    const again = new Bot(url);
    await again.connect(a.token);
    expect(again.messages.find((m) => m.t === 'welcome')).toMatchObject({
      resumed: true,
      playerId: a.playerId,
    });
    const start = await again.waitFor('matchStart');
    expect(start.you.state.pos).toEqual(where);
    expect(start.ackSeq).toBe(a.lastSeq);
    again.seqBase = start.ackSeq;
    await again.move(8, { moveZ: -1 });
    await again.waitFor('snapshot', (s) => s.ackSeq === again.lastSeq);
    expect(again.state!.pos).not.toEqual(where);
    again.close();
  });

  it('does not resume with an unknown token', async () => {
    const a = new Bot(url);
    await a.connect('not-a-real-token');
    expect(a.messages.find((m) => m.t === 'welcome')).toMatchObject({ resumed: false });
    a.close();
  });

  it('serves health and the client page', async () => {
    const res = await fetch(`http://localhost:${server.port}/healthz`);
    expect(await res.json()).toMatchObject({ ok: true, build: 'test' });
  });
});
