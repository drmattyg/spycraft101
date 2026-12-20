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
}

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

  wss.on('connection', (ws: WebSocket) => {
    let session: { playerId: string; match: Match | null } | null = null;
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
          s.match = lobby.create(
            msg.solo,
            opts.testMode ? { seed: msg.seed, itemSeed: msg.itemSeed } : {},
            msg.timerMinutes ?? 0,
          );
          s.match.add(link, msg.avatar);
          return;
        case 'joinMatch': {
          if (match) return;
          const m = lobby.get(msg.code);
          if (!m) {
            link.send({ t: 'error', message: `No match with code ${msg.code}.` });
          } else if (!m.add(link, msg.avatar)) {
            link.send({ t: 'error', message: `Match ${msg.code} is full or already started.` });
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
      if (msg) handle(msg);
    });
    ws.on('close', () => {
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

  return new Promise((resolveStart) => {
    http.listen(opts.port, () => {
      const addr = http.address();
      const port = typeof addr === 'object' && addr ? addr.port : opts.port;
      resolveStart({
        port,
        lobby,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(sweep);
            lobby.closeAll();
            for (const c of wss.clients) c.terminate();
            wss.close();
            http.close(() => done());
          }),
      });
    });
  });
}
