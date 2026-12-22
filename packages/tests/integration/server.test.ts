import { connect } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type RunningServer } from '@spycraft/server';
import { Bot } from './bot.ts';

let server: RunningServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

async function boot(): Promise<{ s: RunningServer; url: string; http: string }> {
  server = await startServer({ port: 0, build: 'test', testMode: true });
  return {
    s: server,
    url: `ws://localhost:${server.port}/ws`,
    http: `http://localhost:${server.port}`,
  };
}

/** Opens a WebSocket by hand and then sends a broken frame, as a flaky client might. */
function sendBadFrame(port: number): Promise<void> {
  return new Promise((done) => {
    const sock = connect(port, 'localhost', () => {
      sock.write(
        'GET /ws HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
          'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n',
      );
    });
    sock.once('data', () => {
      // An unmasked frame with a reserved opcode: the server must reject it, not crash.
      sock.write(Buffer.from([0x83, 0x02, 0x68, 0x69]));
      setTimeout(() => {
        sock.destroy();
        done();
      }, 200);
    });
    sock.on('error', () => {});
  });
}

describe('server robustness (logging and cleanup PR)', () => {
  it('survives a broken WebSocket frame from one client', async () => {
    const { s, http, url } = await boot();
    await sendBadFrame(s.port);
    const res = await fetch(`${http}/healthz`);
    expect(res.ok).toBe(true);
    const a = new Bot(url);
    await a.connect();
    a.close();
  });

  it('on a new deploy: lets a running match finish, sends lobbies to the new version', async () => {
    const { s, url } = await boot();
    const [a, b, c] = [new Bot(url), new Bot(url), new Bot(url)];
    await Promise.all([a.connect(), b.connect(), c.connect()]);
    a.send({ t: 'createMatch', avatar: 'walther', solo: true });
    await a.waitFor('lobbyState');
    a.send({ t: 'ready' });
    await a.waitFor('matchStart');
    b.send({ t: 'createMatch', avatar: 'ginger', solo: false });
    await b.waitFor('lobbyState');

    let drained = false;
    const done = s.drain(60_000).then(() => (drained = true));
    // The lobby is told to reload; the running match keeps going.
    expect((await b.waitFor('error')).message).toMatch(/new version/);
    const before = a.messages.length;
    await a.waitFor('snapshot', () => a.messages.length > before + 2);
    // No new matches on the old server.
    c.send({ t: 'createMatch', avatar: 'foxy', solo: true });
    expect((await c.waitFor('error')).message).toMatch(/new version/);
    expect(drained).toBe(false);
    // Once the last match is over, the server is free to stop.
    a.close();
    await done;
    expect(drained).toBe(true);
    b.close();
    c.close();
  }, 90_000);
});
