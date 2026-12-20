import {
  TUNING,
  collisionWorldFor,
  createTestRoom,
  stepMovement,
  type AvatarId,
  type CollisionWorld,
  type EntityState,
  type InputCommand,
  type MoverState,
  type RoomGeometry,
  type ServerMessage,
} from '@spycraft/shared';

/** What a match needs from a connection. Keeps the sim free of socket details. */
export interface PlayerLink {
  readonly id: string;
  send(msg: ServerMessage): void;
}

interface MatchPlayer {
  link: PlayerLink;
  avatar: AvatarId;
  ready: boolean;
  state: MoverState;
  inputs: InputCommand[];
  ackSeq: number;
}

/** One game: lobby phase until everyone is ready, then a fixed-rate tick loop. */
export class Match {
  readonly players = new Map<string, MatchPlayer>();
  phase: 'lobby' | 'playing' | 'closed' = 'lobby';
  tick = 0;
  private room: RoomGeometry | null = null;
  private world: CollisionWorld | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    readonly code: string,
    readonly solo: boolean,
    readonly seed: number,
    private readonly onClose: () => void,
  ) {}

  get isFull(): boolean {
    return this.players.size >= (this.solo ? 1 : TUNING.lobby.maxPlayers);
  }

  add(link: PlayerLink, avatar: AvatarId): boolean {
    if (this.isFull || this.phase !== 'lobby') return false;
    this.players.set(link.id, {
      link,
      avatar,
      ready: false,
      state: { pos: { x: 0, y: 0, z: 0 }, yaw: 0 },
      inputs: [],
      ackSeq: 0,
    });
    this.broadcastLobby();
    return true;
  }

  remove(id: string): void {
    if (!this.players.delete(id)) return;
    if (this.players.size === 0) {
      this.close();
      return;
    }
    if (this.phase === 'lobby') this.broadcastLobby();
  }

  setReady(id: string): void {
    const p = this.players.get(id);
    if (!p || this.phase !== 'lobby') return;
    p.ready = true;
    this.broadcastLobby();
    const everyone = [...this.players.values()];
    if (this.isFull && everyone.every((q) => q.ready)) this.start();
  }

  queueInputs(id: string, cmds: InputCommand[]): void {
    const p = this.players.get(id);
    if (!p || this.phase !== 'playing') return;
    for (const c of cmds) if (c.seq > p.ackSeq) p.inputs.push(c);
    p.inputs.sort((a, b) => a.seq - b.seq);
    if (p.inputs.length > TUNING.net.maxQueuedInputs) {
      p.inputs.splice(0, p.inputs.length - TUNING.net.maxQueuedInputs);
    }
  }

  close(): void {
    if (this.phase === 'closed') return;
    this.phase = 'closed';
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.onClose();
  }

  private start(): void {
    this.phase = 'playing';
    this.room = createTestRoom();
    this.world = collisionWorldFor(this.room);
    let i = 0;
    for (const p of this.players.values()) {
      const spawn = this.room.spawns[i % this.room.spawns.length]!;
      // Face the middle of the room.
      const c = this.room.size / 2;
      const yaw = Math.atan2(-(c - spawn.x), -(c - spawn.z));
      p.state = { pos: { ...spawn }, yaw };
      i++;
      p.link.send({
        t: 'matchStart',
        seed: this.seed,
        room: this.room,
        you: { id: p.link.id, pos: p.state.pos, yaw },
      });
    }
    this.timer = setInterval(() => this.step(), 1000 / TUNING.net.tickHz);
  }

  /** One server tick. Public so tests can drive it without timers. */
  step(): void {
    if (this.phase !== 'playing' || !this.world) return;
    this.tick++;
    for (const p of this.players.values()) {
      const n = Math.min(p.inputs.length, TUNING.net.maxInputsPerTick);
      for (const cmd of p.inputs.splice(0, n)) {
        p.state = stepMovement(p.state, cmd, this.world);
        p.ackSeq = cmd.seq;
      }
    }
    const { tickHz, snapshotHz } = TUNING.net;
    const sendNow =
      Math.floor((this.tick * snapshotHz) / tickHz) !==
      Math.floor(((this.tick - 1) * snapshotHz) / tickHz);
    if (sendNow) this.sendSnapshots();
  }

  private sendSnapshots(): void {
    for (const p of this.players.values()) {
      p.link.send({
        t: 'snapshot',
        tick: this.tick,
        ackSeq: p.ackSeq,
        you: { pos: p.state.pos, yaw: p.state.yaw },
        others: this.visibleTo(p),
      });
    }
  }

  /**
   * Hidden-information filter. Only send opponents this player can see.
   * M0 has one room, so everyone is visible; phase 1.2 adds the room/door rule.
   */
  private visibleTo(viewer: MatchPlayer): EntityState[] {
    const out: EntityState[] = [];
    for (const p of this.players.values()) {
      if (p === viewer) continue;
      out.push({ id: p.link.id, avatar: p.avatar, pos: p.state.pos, yaw: p.state.yaw });
    }
    return out;
  }

  private broadcastLobby(): void {
    const msg: ServerMessage = {
      t: 'lobbyState',
      code: this.code,
      solo: this.solo,
      players: [...this.players.values()].map((p) => ({
        id: p.link.id,
        avatar: p.avatar,
        ready: p.ready,
      })),
    };
    for (const p of this.players.values()) p.link.send(msg);
  }
}
