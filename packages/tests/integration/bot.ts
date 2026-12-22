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
  doorsOfRoom,
  roomAt,
  type Building,
  type DoorInfo,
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

  /** Looks down at the floor in front, without moving. */
  async lookDown(): Promise<void> {
    await this.move(4, { yaw: this.state!.yaw, pitch: -1.2 });
  }

  /** Latest snapshot, if any. */
  get snapshot(): Extract<ServerMessage, { t: 'snapshot' }> | null {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i]!;
      if (m.t === 'snapshot') return m;
    }
    return null;
  }

  /**
   * Walks room to room along doors on the current floor to reach `target`,
   * opening closed doors and kicking locked ones on the way.
   */
  async travelTo(b: Building, target: number): Promise<void> {
    const start = roomAt(this.state!.pos);
    const prev = new Map<number, { room: number; door: DoorInfo }>();
    const queue = [start];
    const seen = new Set([start]);
    while (queue.length) {
      const r = queue.shift()!;
      for (const d of doorsOfRoom(b, r)) {
        const next = d.a === r ? d.b : d.a;
        if (seen.has(next)) continue;
        seen.add(next);
        prev.set(next, { room: r, door: d });
        queue.push(next);
      }
    }
    const path: { room: number; door: DoorInfo }[] = [];
    for (let r = target; r !== start;) {
      const step = prev.get(r);
      if (!step) throw new Error(`no route from ${start} to ${target}`);
      path.unshift(step);
      r = step.room;
    }
    for (const { room, door } of path) await this.passDoor(b, door, room);
  }

  private async passDoor(b: Building, door: DoorInfo, from: number): Promise<void> {
    const c = {
      x: (door.box.min.x + door.box.max.x) / 2,
      z: (door.box.min.z + door.box.max.z) / 2,
    };
    const rb = b.rooms[from]!.bounds;
    const rc = { x: (rb.min.x + rb.max.x) / 2, z: (rb.min.z + rb.max.z) / 2 };
    const inward =
      door.along === 'x' ? { x: 0, z: Math.sign(rc.z - c.z) } : { x: Math.sign(rc.x - c.x), z: 0 };
    await this.walkTo(rc.x, rc.z, 0.5);
    await this.walkTo(c.x + inward.x * 1.2, c.z + inward.z * 1.2, 0.2);
    await this.face(c.x, c.z);
    for (let tries = 0; tries < 60; tries++) {
      const d = this.snapshot?.doors.find((x) => x.id === door.id);
      if (d && (d.open || d.broken)) break;
      this.send({ t: 'action', kind: 'use' });
      // A kick takes a second; opening shows up in the next snapshot or two.
      await new Promise((r) => setTimeout(r, d?.locked ? 1300 : 300));
    }
    await this.walkTo(c.x - inward.x * 1.5, c.z - inward.z * 1.5, 0.3);
  }

  /**
   * Plays the lockpick minigame perfectly: for each ring, waits until its notch
   * reaches the pin by our own clock and presses then, as the browser client does.
   */
  async pickLock(timeoutMs = 15_000): Promise<void> {
    const first = await this.waitFor('snapshot', (s) => !!s.busy?.pick, timeoutMs);
    const start = Date.now() - first.busy!.pick!.elapsed * 1000;
    const rings = first.busy!.pick!.rings;
    let t = first.busy!.pick!.elapsed;
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i]!;
      // Next time phase + speed * t is a whole number of turns, a little in the future.
      const a = -r.phase / r.speed;
      const period = (Math.PI * 2) / Math.abs(r.speed);
      const from = Math.max(t, (Date.now() - start) / 1000) + 0.1;
      t = a + Math.ceil((from - a) / period) * period;
      await new Promise((res) => setTimeout(res, Math.max(0, start + t * 1000 - Date.now())));
      this.send({ t: 'action', kind: 'pickPress', time: t });
      if (i < rings.length - 1)
        await this.waitFor('snapshot', (s) => (s.busy?.pick?.done ?? 0) > i, timeoutMs);
    }
  }

  get lastSeq(): number {
    return this.seq;
  }

  close(): void {
    this.ws.close();
  }
}
