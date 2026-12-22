import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  PROTOCOL_VERSION,
  decodeClientMessage,
  encode,
  type ClientMessage,
  type ServerMessage,
} from '@spycraft/shared';
import { Lobby } from './lobby.ts';
import { log, logError } from './log.ts';
import type { Match, PlayerLink } from './match.ts';

export interface ServerOptions {
  port: number;
  /** Built client files. Defaults to packages/client/dist. */
  staticDir?: string;
  /** Shown in the lobby so testers know which build they are playing. */
  build?: string;
  /** Lets createMatch fix the seeds. Tests only, never in production. */
  testMode?: boolean;
}

export interface RunningServer {
  port: number;
  lobby: Lobby;
  close(): Promise<void>;
  /**
   * A new version is taking over (Render sends SIGTERM on each deploy). Stop
   * taking new matches, let running ones finish, and resolve once none are
   * left playing or after maxMs, whichever comes first.
   */
  drain(maxMs: number): Promise<void>;
}

const UPDATED = 'A new version of the game is live. Reload the page to keep playing.';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

function defaultStaticDir(): string {
  // Same relative path from src/ (dev) and dist/ (built).
  return resolve(fileURLToPath(new URL('.', import.meta.url)), '../../client/dist');
}

function serveStatic(dir: string, req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', 'http://x');
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  let file = join(dir, rel);
  if (!file.startsWith(dir)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dir, 'index.html');
  if (!existsSync(file)) {
    res
      .writeHead(404, { 'content-type': 'text/plain' })
      .end('Client not built. Run npm run build.');
    return;
  }
  const ext = extname(file);
  const cache = rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'cache-control': cache,
  });
  createReadStream(file).pipe(res);
}

export function startServer(opts: ServerOptions): Promise<RunningServer> {
  const staticDir = resolve(opts.staticDir ?? defaultStaticDir());
  const build = opts.build ?? 'dev';
  const lobby = new Lobby();

  const http = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ ok: true, build, matches: lobby.size }));
      return;
    }
    serveStatic(staticDir, req, res);
  });

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 64 * 1024 });

  /** Session token -> the player it belongs to and their match, so a dropped player can rejoin. */
  const sessions = new Map<string, { playerId: string; match: Match | null }>();

  let draining = false;
  let sockets = 0;
  wss.on('error', (err) => logError('wss.error', err));

  wss.on('connection', (ws: WebSocket) => {
    let session: { playerId: string; match: Match | null } | null = null;
    sockets++;
    // Without this listener a bad frame from one client would throw and take the whole server down.
    ws.on('error', (err) => logError('ws.error', err, { player: session?.playerId ?? null }));
    const link: PlayerLink = {
      get id() {
        return session?.playerId ?? '';
      },
      send(msg: ServerMessage) {
        if (ws.readyState === WebSocket.OPEN) ws.send(encode(msg));
      },
    };

    const handle = (msg: ClientMessage): void => {
      if (msg.t === 'hello') {
        if (msg.protocol !== PROTOCOL_VERSION) {
          link.send({ t: 'error', message: 'Game was updated. Reload the page.' });
          return;
        }
        if (session) return;
        if (draining) {
          link.send({ t: 'error', message: UPDATED });
          return;
        }
        const old = msg.token ? sessions.get(msg.token) : undefined;
        if (msg.token && old?.match?.isDisconnected(old.playerId)) {
          session = old;
          link.send({
            t: 'welcome',
            playerId: old.playerId,
            build,
            token: msg.token,
            resumed: true,
          });
          old.match.reconnect(old.playerId, link);
          return;
        }
        const token = randomUUID();
        session = { playerId: randomUUID().slice(0, 8), match: null };
        sessions.set(token, session);
        link.send({ t: 'welcome', playerId: session.playerId, build, token, resumed: false });
        return;
      }
      if (!session) return;
      const s = session;
      const match = s.match?.phase === 'closed' ? null : s.match;
      switch (msg.t) {
        case 'createMatch':
          if (match) return;
          if (draining) return link.send({ t: 'error', message: UPDATED });
          s.match = lobby.create(
            msg.solo,
            opts.testMode ? { seed: msg.seed, itemSeed: msg.itemSeed } : {},
            msg.timerMinutes ?? 0,
          );
          s.match.add(link, msg.avatar);
          return;
        case 'joinMatch': {
          if (match) return;
          if (draining) return link.send({ t: 'error', message: UPDATED });
          const m = lobby.get(msg.code);
          if (!m) {
            link.send({ t: 'error', message: `No match with code ${msg.code}.` });
          } else if (!m.add(link, msg.avatar)) {
            link.send({ t: 'error', message: `Match ${msg.code} is full (6 spies).` });
          } else {
            s.match = m;
          }
          return;
        }
        case 'ready':
          match?.setReady(s.playerId);
          return;
        case 'rematch':
          match?.rematch(s.playerId);
          return;
        case 'input':
          match?.queueInputs(s.playerId, msg.cmds);
          return;
        case 'action':
          match?.action(s.playerId, msg);
          return;
        case 'debugGive':
          if (opts.testMode) match?.debugGive(s.playerId, msg.kind);
          return;
        case 'debugTeleport':
          if (opts.testMode) match?.debugTeleport(s.playerId, msg.pos);
          return;
        case 'ping':
          link.send({ t: 'pong', clientTime: msg.clientTime, serverTime: Date.now() });
          return;
      }
    };

    ws.on('message', (data) => {
      const msg = decodeClientMessage(data.toString());
      if (!msg) return;
      try {
        handle(msg);
      } catch (err) {
        logError('message.crash', err, { type: msg.t, player: session?.playerId ?? null });
      }
    });
    ws.on('close', (code) => {
      sockets--;
      log('ws.close', {
        player: session?.playerId ?? null,
        code,
        match: session?.match?.code ?? null,
        phase: session?.match?.phase ?? null,
      });
      if (!session?.match) return;
      session.match.disconnect(session.playerId);
      if (!session.match.players.has(session.playerId)) session.match = null;
    });
  });

  // Forget sessions whose match has ended or never started.
  const sweep = setInterval(() => {
    for (const [token, s] of sessions) {
      if (!s.match || s.match.phase === 'closed' || !s.match.players.has(s.playerId)) {
        sessions.delete(token);
      }
    }
  }, 60_000);
  sweep.unref();

  // A line a minute on how busy the server is, to spot leaks and memory trouble.
  const stats = setInterval(() => {
    const mem = process.memoryUsage();
    const phases: Record<string, number> = {};
    for (const m of lobby.all()) phases[m.phase] = (phases[m.phase] ?? 0) + 1;
    log('stats', {
      sockets,
      sessions: sessions.size,
      matches: lobby.size,
      lobby: phases.lobby ?? 0,
      playing: phases.playing ?? 0,
      ended: phases.ended ?? 0,
      rssMb: Math.round(mem.rss / 1e6),
      heapMb: Math.round(mem.heapUsed / 1e6),
      draining,
    });
  }, 60_000);
  stats.unref();

  // Matches still being played by someone; one everybody has dropped from need not hold up a deploy.
  const playing = () =>
    lobby
      .all()
      .filter(
        (m) => m.phase === 'playing' && [...m.players.keys()].some((id) => !m.isDisconnected(id)),
      ).length;
  const drain = (maxMs: number): Promise<void> => {
    draining = true;
    log('drain.start', { playing: playing(), matches: lobby.size, maxMs });
    // Lobbies and results screens can't continue here: tell them to reload onto the new version.
    for (const m of lobby.all()) {
      m.draining = true;
      if (m.phase === 'playing') {
        m.onEnd = () => {
          for (const p of m.players.values()) p.link?.send({ t: 'error', message: UPDATED });
        };
      } else {
        for (const p of m.players.values()) p.link?.send({ t: 'error', message: UPDATED });
        m.close('new version');
      }
    }
    return new Promise((done) => {
      const started = Date.now();
      const check = setInterval(() => {
        if (playing() === 0 || Date.now() - started >= maxMs) {
          clearInterval(check);
          log('drain.done', {
            playing: playing(),
            seconds: Math.round((Date.now() - started) / 1000),
          });
          done();
        }
      }, 1000);
    });
  };

  return new Promise((resolveStart) => {
    http.listen(opts.port, () => {
      const addr = http.address();
      const port = typeof addr === 'object' && addr ? addr.port : opts.port;
      resolveStart({
        port,
        lobby,
        drain,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(sweep);
            clearInterval(stats);
            lobby.closeAll();
            for (const c of wss.clients) c.terminate();
            wss.close();
            http.close(() => done());
          }),
      });
    });
  });
}
