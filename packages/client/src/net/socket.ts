import {
  decodeServerMessage,
  encode,
  type ClientMessage,
  type ServerMessage,
} from '@spycraft/shared';

type Handler = (msg: ServerMessage) => void;

/**
 * The game WebSocket. Connects to the same host the page came from and can
 * reconnect. `?lag=150` in the page URL adds that many milliseconds each way,
 * to feel what a distant server is like.
 */
export class GameSocket {
  private ws!: WebSocket;
  private handlers: Handler[] = [];
  private openHandlers: (() => void)[] = [];
  private closeHandlers: (() => void)[] = [];
  readonly lagMs = Math.max(0, Number(new URLSearchParams(location.search).get('lag')) || 0);

  constructor() {
    this.connect();
  }

  connect(): void {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    this.ws = ws;
    ws.addEventListener('open', () => {
      for (const h of this.openHandlers) h();
    });
    ws.addEventListener('message', (e) => {
      const msg = decodeServerMessage(String(e.data));
      this.later(() => {
        if (this.ws === ws) for (const h of this.handlers) h(msg);
      });
    });
    ws.addEventListener('close', () => {
      if (this.ws === ws) for (const h of this.closeHandlers) h();
    });
  }

  private later(fn: () => void): void {
    if (this.lagMs > 0) setTimeout(fn, this.lagMs);
    else fn();
  }

  onOpen(fn: () => void): void {
    this.openHandlers.push(fn);
    if (this.ws.readyState === WebSocket.OPEN) fn();
  }

  onMessage(fn: Handler): void {
    this.handlers.push(fn);
  }

  onClose(fn: () => void): void {
    this.closeHandlers.push(fn);
  }

  send(msg: ClientMessage): void {
    const ws = this.ws;
    this.later(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(encode(msg));
    });
  }
}
