import {
  BUILDING_WIDTH,
  TUNING,
  buildingCollision,
  doorsOfRoom,
  findDoorInReach,
  generateBuilding,
  newMover,
  roomAt,
  setDoorSolid,
  stepMovement,
  type ActionKind,
  type AvatarId,
  type BoxCollisionWorld,
  type Building,
  type DoorInfo,
  type EntityState,
  type InputCommand,
  type MovementEnv,
  type MoverState,
  type ServerMessage,
} from '@spycraft/shared';

/** What a match needs from a connection. Keeps the sim free of socket details. */
export interface PlayerLink {
  readonly id: string;
  send(msg: ServerMessage): void;
}

interface MatchPlayer {
  id: string;
  /** Null while the player is disconnected and may still rejoin. */
  link: PlayerLink | null;
  dropTimer: ReturnType<typeof setTimeout> | null;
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
  private building: Building | null = null;
  private collision: BoxCollisionWorld | null = null;
  private env: MovementEnv | null = null;
  /** Open flag per door id. */
  doorOpen: boolean[] = [];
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
      id: link.id,
      link,
      dropTimer: null,
      avatar,
      ready: false,
      state: newMover({ x: 0, y: 0, z: 0 }, 0),
      inputs: [],
      ackSeq: 0,
    });
    this.broadcastLobby();
    return true;
  }

  remove(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    if (p.dropTimer) clearTimeout(p.dropTimer);
    this.players.delete(id);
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

  /**
   * Connection lost. In the lobby the player leaves; mid-match their spy stays
   * where it is and they have a grace period to rejoin.
   */
  disconnect(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    if (this.phase !== 'playing') {
      this.remove(id);
      return;
    }
    p.link = null;
    p.inputs = [];
    p.dropTimer = setTimeout(() => this.remove(id), TUNING.net.reconnectGraceMs);
  }

  /** Reattaches a returning player and resends the match start with their current state. */
  reconnect(id: string, link: PlayerLink): boolean {
    const p = this.players.get(id);
    if (!p || this.phase !== 'playing') return false;
    if (p.dropTimer) clearTimeout(p.dropTimer);
    p.dropTimer = null;
    p.link = link;
    link.send({ t: 'matchStart', seed: this.seed, you: { id, state: p.state }, ackSeq: p.ackSeq });
    return true;
  }

  isDisconnected(id: string): boolean {
    const p = this.players.get(id);
    return !!p && p.link === null;
  }

  close(): void {
    if (this.phase === 'closed') return;
    this.phase = 'closed';
    for (const p of this.players.values()) if (p.dropTimer) clearTimeout(p.dropTimer);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.onClose();
  }

  /** Handles a discrete request. The server works out the target from its own state. */
  action(id: string, kind: ActionKind): void {
    const p = this.players.get(id);
    if (!p || this.phase !== 'playing') return;
    if (kind === 'use') {
      const door = this.building && findDoorInReach(this.building, p.state);
      if (door) this.toggleDoor(door);
    }
  }

  private toggleDoor(d: DoorInfo): void {
    if (!this.collision) return;
    const open = !this.doorOpen[d.id];
    if (!open) {
      // Don't close a door on someone standing in the doorway.
      for (const q of this.players.values()) {
        const r = TUNING.player.radius;
        const inGap =
          q.state.pos.x + r > d.box.min.x &&
          q.state.pos.x - r < d.box.max.x &&
          q.state.pos.z + r > d.box.min.z &&
          q.state.pos.z - r < d.box.max.z &&
          q.state.pos.y < d.box.max.y;
        if (inGap) return;
      }
    }
    this.doorOpen[d.id] = open;
    setDoorSolid(this.collision, d, open);
  }

  private start(): void {
    this.phase = 'playing';
    this.building = generateBuilding(this.seed);
    this.collision = buildingCollision(this.building);
    this.env = { collision: this.collision, ladders: this.building.ladders };
    this.doorOpen = this.building.doors.map(() => false);
    let i = 0;
    for (const p of this.players.values()) {
      const spawn = this.building.spawns[i % this.building.spawns.length]!;
      // Face a door of the spawn room.
      const door = doorsOfRoom(this.building, roomAt(spawn))[0];
      const c = door
        ? { x: (door.box.min.x + door.box.max.x) / 2, z: (door.box.min.z + door.box.max.z) / 2 }
        : { x: BUILDING_WIDTH / 2, z: BUILDING_WIDTH / 2 };
      const yaw = Math.atan2(-(c.x - spawn.x), -(c.z - spawn.z));
      p.state = newMover(spawn, yaw);
      i++;
      p.link?.send({
        t: 'matchStart',
        seed: this.seed,
        you: { id: p.id, state: p.state },
        ackSeq: 0,
      });
    }
    this.timer = setInterval(() => this.step(), 1000 / TUNING.net.tickHz);
  }

  /** One server tick. Public so tests can drive it without timers. */
  step(): void {
    if (this.phase !== 'playing' || !this.env) return;
    this.tick++;
    for (const p of this.players.values()) {
      const n = Math.min(p.inputs.length, TUNING.net.maxInputsPerTick);
      for (const cmd of p.inputs.splice(0, n)) {
        p.state = stepMovement(p.state, cmd, this.env);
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
      p.link?.send({
        t: 'snapshot',
        tick: this.tick,
        ackSeq: p.ackSeq,
        you: p.state,
        others: this.visibleTo(p),
        doors: this.doorsVisibleTo(p),
      });
    }
  }

  /**
   * Hidden-information filter: rooms the viewer can see into. Their own room,
   * rooms through an open door, and rooms joined by a ladder hatch.
   */
  private roomsSeenFrom(room: number): Set<number> {
    const out = new Set([room]);
    const b = this.building;
    if (!b) return out;
    for (const d of doorsOfRoom(b, room)) {
      if (this.doorOpen[d.id]) out.add(d.a === room ? d.b : d.a);
    }
    for (const l of b.ladders) {
      if (l.from === room) out.add(l.to);
      if (l.to === room) out.add(l.from);
    }
    return out;
  }

  /** Opponents the viewer can see. Anyone else is never sent. */
  private visibleTo(viewer: MatchPlayer): EntityState[] {
    const seen = this.roomsSeenFrom(roomAt(viewer.state.pos));
    const out: EntityState[] = [];
    for (const p of this.players.values()) {
      if (p === viewer || !seen.has(roomAt(p.state.pos))) continue;
      out.push({ id: p.id, avatar: p.avatar, pos: p.state.pos, yaw: p.state.yaw });
    }
    return out;
  }

  /** Only the doors of the viewer's own room, so door changes elsewhere don't reveal the opponent. */
  private doorsVisibleTo(viewer: MatchPlayer): { id: number; open: boolean }[] {
    if (!this.building) return [];
    return doorsOfRoom(this.building, roomAt(viewer.state.pos)).map((d) => ({
      id: d.id,
      open: this.doorOpen[d.id] ?? false,
    }));
  }

  private broadcastLobby(): void {
    const msg: ServerMessage = {
      t: 'lobbyState',
      code: this.code,
      solo: this.solo,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        avatar: p.avatar,
        ready: p.ready,
      })),
    };
    for (const p of this.players.values()) p.link?.send(msg);
  }
}
