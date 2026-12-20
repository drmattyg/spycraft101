import {
  decodeServerMessage,
  encode,
  type ClientMessage,
  type ServerMessage,
} from '@spycraft/shared';

type Handler = (msg: ServerMessage) => void;

/** Thin wrapper over the game WebSocket. Connects to the same host the page came from. */
export class GameSocket {
  private ws: WebSocket;
  private handlers: Handler[] = [];
  private closeHandlers: (() => void)[] = [];

  constructor() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.ws = new WebSocket(`${proto}//${location.host}/ws`);
    this.ws.addEventListener('message', (e) => {
      const msg = decodeServerMessage(String(e.data));
      for (const h of this.handlers) h(msg);
    });
    this.ws.addEventListener('close', () => {
      for (const h of this.closeHandlers) h();
    });
  }

  onOpen(fn: () => void): void {
    if (this.ws.readyState === WebSocket.OPEN) fn();
    else this.ws.addEventListener('open', fn, { once: true });
  }

  onMessage(fn: Handler): void {
    this.handlers.push(fn);
  }

  onClose(fn: () => void): void {
    this.closeHandlers.push(fn);
  }

  send(msg: ClientMessage): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(encode(msg));
  }
}
