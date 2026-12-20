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

  wss.on('connection', (ws: WebSocket) => {
    const link: PlayerLink = {
      id: randomUUID().slice(0, 8),
      send(msg: ServerMessage) {
        if (ws.readyState === WebSocket.OPEN) ws.send(encode(msg));
      },
    };
    let match: Match | null = null;

    const handle = (msg: ClientMessage): void => {
      switch (msg.t) {
        case 'hello':
          if (msg.protocol !== PROTOCOL_VERSION) {
            link.send({ t: 'error', message: 'Game was updated. Reload the page.' });
            return;
          }
          link.send({ t: 'welcome', playerId: link.id, build });
          return;
        case 'createMatch':
          if (match) return;
          match = lobby.create(msg.solo);
          match.add(link, msg.avatar);
          return;
        case 'joinMatch': {
          if (match) return;
          const m = lobby.get(msg.code);
          if (!m) {
            link.send({ t: 'error', message: `No match with code ${msg.code}.` });
          } else if (!m.add(link, msg.avatar)) {
            link.send({ t: 'error', message: `Match ${msg.code} is full or already started.` });
          } else {
            match = m;
          }
          return;
        }
        case 'ready':
          match?.setReady(link.id);
          return;
        case 'input':
          match?.queueInputs(link.id, msg.cmds);
          return;
        case 'action':
          match?.action(link.id, msg.kind);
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
    ws.on('close', () => match?.remove(link.id));
  });

  return new Promise((resolveStart) => {
    http.listen(opts.port, () => {
      const addr = http.address();
      const port = typeof addr === 'object' && addr ? addr.port : opts.port;
      resolveStart({
        port,
        lobby,
        close: () =>
          new Promise<void>((done) => {
            lobby.closeAll();
            for (const c of wss.clients) c.terminate();
            wss.close();
            http.close(() => done());
          }),
      });
    });
  });
}
