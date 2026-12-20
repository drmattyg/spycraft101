import { WebSocket } from 'ws';
import {
  PROTOCOL_VERSION,
  TUNING,
  decodeServerMessage,
  encode,
  type ClientMessage,
  type InputCommand,
  type MoverState,
  type ServerMessage,
} from '@spycraft/shared';

/** Scripted WebSocket client used by integration tests. Optional artificial latency each way. */
export class Bot {
  readonly messages: ServerMessage[] = [];
  playerId = '';
  private ws: WebSocket;
  private waiters: { pred: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }[] =
    [];
  private seq = 0;

  constructor(
    url: string,
    private readonly latencyMs = 0,
  ) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (data) => {
      const msg = decodeServerMessage(data.toString());
      setTimeout(() => this.receive(msg), this.latencyMs);
    });
  }

  private receive(msg: ServerMessage): void {
    this.messages.push(msg);
    if (msg.t === 'welcome') this.playerId = msg.playerId;
    this.waiters = this.waiters.filter((w) => {
      if (!w.pred(msg)) return true;
      w.resolve(msg);
      return false;
    });
  }

  token = '';

  async connect(token?: string): Promise<void> {
    await new Promise<void>((res, rej) => {
      this.ws.once('open', () => res());
      this.ws.once('error', rej);
    });
    this.send({ t: 'hello', protocol: PROTOCOL_VERSION, ...(token ? { token } : {}) });
    const w = await this.waitFor('welcome');
    this.token = w.token;
  }

  /** Continue sequence numbers from where the server left off (after rejoining). */
  set seqBase(n: number) {
    this.seq = Math.max(this.seq, n);
  }

  send(msg: ClientMessage): void {
    setTimeout(() => this.ws.send(encode(msg)), this.latencyMs);
  }

  waitFor<T extends ServerMessage['t']>(
    t: T,
    pred: (m: Extract<ServerMessage, { t: T }>) => boolean = () => true,
    timeoutMs = 5000,
  ): Promise<Extract<ServerMessage, { t: T }>> {
    type M = Extract<ServerMessage, { t: T }>;
    const existing = this.messages.find((m): m is M => m.t === t && pred(m as M));
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${t}`)), timeoutMs);
      this.waiters.push({
        pred: (m) => m.t === t && pred(m as M),
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m as M);
        },
      });
    });
  }

  /** Sends n movement steps with the same stick input, paced in real time like a real client. */
  async move(n: number, input: Partial<Omit<InputCommand, 'seq'>>): Promise<void> {
    const batch = 4;
    for (let i = 0; i < n; i += batch) {
      const cmds: InputCommand[] = [];
      for (let j = i; j < Math.min(n, i + batch); j++) {
        cmds.push({ seq: ++this.seq, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0, ...input });
      }
      this.send({ t: 'input', cmds });
      await new Promise((r) => setTimeout(r, (batch * 1000) / TUNING.net.moveStepHz));
    }
  }

  /** Latest own state from a snapshot. */
  get state(): MoverState | null {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i]!;
      if (m.t === 'snapshot') return m.you;
    }
    return null;
  }

  /** Walks in a straight line toward (x, z) until within tolerance. */
  async walkTo(x: number, z: number, tolerance = 0.3, timeoutMs = 8000): Promise<void> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const s = this.state;
      if (s) {
        const dx = x - s.pos.x;
        const dz = z - s.pos.z;
        if (Math.hypot(dx, dz) < tolerance) return;
        await this.move(4, { moveZ: 1, yaw: Math.atan2(-dx, -dz) });
      } else {
        await new Promise((r) => setTimeout(r, 50));
      }
      if (Date.now() > end)
        throw new Error(`walkTo(${x}, ${z}) timed out at ${JSON.stringify(s?.pos)}`);
    }
  }

  /** Turns to face (x, z) without moving. */
  async face(x: number, z: number): Promise<void> {
    const s = this.state!;
    await this.move(4, { yaw: Math.atan2(-(x - s.pos.x), -(z - s.pos.z)) });
  }

  get lastSeq(): number {
    return this.seq;
  }

  close(): void {
    this.ws.close();
  }
}
