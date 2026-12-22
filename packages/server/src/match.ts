import {
  MatchSim,
  TUNING,
  makeItem,
  AVATAR_IDS,
  type ActionMsg,
  type ItemKind,
  type AvatarId,
  type InputCommand,
  type MatchEndMsg,
  type ServerMessage,
  type Vec3,
} from '@spycraft/shared';
import { log, logError } from './log.ts';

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
  inputs: InputCommand[];
}

/**
 * One game: lobby until everyone is ready, then a fixed-rate tick loop around
 * the shared MatchSim, which owns all the rules.
 */
export class Match {
  readonly players = new Map<string, MatchPlayer>();
  phase: 'lobby' | 'playing' | 'ended' | 'closed' = 'lobby';
  sim: MatchSim | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private ending: MatchEndMsg | null = null;
  private rematchVotes = new Set<string>();
  /** Closes a lobby or results screen nobody has moved on from. */
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  /** Set while the server shuts down for a new version: no rematch here, and say why. */
  draining = false;
  /** Called after a match ends, so a draining server can tell when it is free to exit. */
  onEnd: () => void = () => {};

  constructor(
    readonly code: string,
    readonly solo: boolean,
    public seed: number,
    /** Secret seed for item placement and dice rolls. Never sent to clients. */
    private itemSeed: number,
    readonly timerMinutes: number,
    /** Fresh seeds for a rematch. */
    private readonly newSeeds: () => { seed: number; itemSeed: number },
    private readonly onClose: () => void,
  ) {
    log('match.create', { code, solo, timerMinutes });
    this.armIdle(TUNING.net.lobbyIdleMs, 'lobby idle');
  }

  /** (Re)starts the timer that closes this match if it sits in the lobby or on the results screen. */
  private armIdle(ms: number, reason: string): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      log('match.idle', { code: this.code, phase: this.phase, reason });
      for (const p of this.players.values())
        p.link?.send({
          t: 'error',
          message: 'This match closed after sitting idle. Reload to play again.',
        });
      this.close(reason);
    }, ms);
    this.idleTimer.unref?.();
  }

  get isFull(): boolean {
    return this.players.size >= (this.solo ? 1 : TUNING.lobby.maxPlayers);
  }

  /**
   * Joins the room. Like trampoline-skate's rooms, you can join at any time:
   * in the lobby, mid-match (your spy drops into an empty room at once), or on
   * the results screen (you are in the rematch). Each spy is a different
   * character, so a taken pick becomes the first free one.
   */
  add(link: PlayerLink, avatar: AvatarId): boolean {
    if (this.isFull || this.phase === 'closed') return false;
    const taken = new Set([...this.players.values()].map((p) => p.avatar));
    const pick = taken.has(avatar) ? (AVATAR_IDS.find((a) => !taken.has(a)) ?? avatar) : avatar;
    const p: MatchPlayer = {
      id: link.id,
      link,
      dropTimer: null,
      avatar: pick,
      ready: this.phase !== 'lobby',
      inputs: [],
    };
    this.players.set(link.id, p);
    log('match.join', {
      code: this.code,
      player: p.id,
      phase: this.phase,
      players: this.players.size,
    });
    if (this.phase === 'lobby') this.broadcastLobby();
    else if (this.phase === 'playing') this.dropIn(p);
    else this.broadcastEnd();
    return true;
  }

  /** A late joiner's spy enters the running match. */
  private dropIn(p: MatchPlayer): void {
    const sim = this.sim!;
    const sp = sim.addPlayer(p.id, p.avatar);
    p.link?.send({
      t: 'matchStart',
      seed: this.seed,
      you: { id: p.id, state: sp.state },
      ackSeq: 0,
    });
  }

  /** Players needed before a match can start: 1 solo, else 2. */
  private get minPlayers(): number {
    return this.solo ? 1 : TUNING.lobby.minPlayers;
  }

  remove(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    if (p.dropTimer) clearTimeout(p.dropTimer);
    this.players.delete(id);
    this.rematchVotes.delete(id);
    log('match.leave', {
      code: this.code,
      player: id,
      phase: this.phase,
      players: this.players.size,
    });
    // Their spy leaves too; what they carried stays behind in a bag.
    if (this.phase === 'playing' || this.phase === 'ended') this.sim?.removePlayer(id);
    if (this.players.size === 0) {
      this.close('empty');
      return;
    }
    if (this.phase === 'lobby') this.broadcastLobby();
    if (this.phase === 'lobby') this.maybeStart();
    if (this.phase === 'ended') this.maybeRematch();
  }

  setReady(id: string): void {
    const p = this.players.get(id);
    if (!p || this.phase !== 'lobby') return;
    p.ready = true;
    this.broadcastLobby();
    this.maybeStart();
  }

  /** Starts once at least two spies (one solo) are in and everyone is ready. */
  private maybeStart(): void {
    const everyone = [...this.players.values()];
    if (everyone.length >= this.minPlayers && everyone.every((q) => q.ready)) this.start();
  }

  queueInputs(id: string, cmds: InputCommand[]): void {
    const p = this.players.get(id);
    const sp = this.sim?.players.get(id);
    if (!p || !sp || this.phase !== 'playing') return;
    for (const c of cmds) if (c.seq > sp.ackSeq) p.inputs.push(c);
    p.inputs.sort((a, b) => a.seq - b.seq);
    if (p.inputs.length > TUNING.net.maxQueuedInputs) {
      p.inputs.splice(0, p.inputs.length - TUNING.net.maxQueuedInputs);
    }
  }

  /** Handles a discrete request. The sim works out the target from its own state. */
  action(id: string, msg: ActionMsg): void {
    const sim = this.sim;
    if (this.phase !== 'playing' || !sim) return;
    switch (msg.kind) {
      case 'use':
        return sim.use(id);
      case 'useKey':
        return sim.useKey(id);
      case 'equip':
        return sim.equip(id, msg.itemId ?? null);
      case 'craft':
        return sim.craft(id, msg.parts ?? []);
      case 'placeTrap':
        return msg.itemId == null ? undefined : sim.placeTrap(id, msg.itemId);
      case 'cancelPlacement':
        return sim.cancelPlacement(id);
      case 'useScanner':
        return sim.useScanner(id);
      case 'disarm':
        return sim.disarm(id);
      case 'pickPress':
        return sim.pickPress(id, msg.time ?? -1);
      case 'cancelBusy':
        return sim.cancelBusy(id);
    }
  }

  /** Test servers only. */
  debugTeleport(id: string, pos: Vec3): void {
    if (this.phase === 'playing') this.sim?.teleport(id, pos);
  }

  /** Test servers only. */
  debugGive(id: string, kind: ItemKind): void {
    if (this.phase === 'playing') this.sim?.giveItem(id, makeItem(0, kind));
  }

  /**
   * Connection lost. In the lobby the player leaves; mid-match their spy stays
   * where it is and they have a grace period to rejoin.
   */
  disconnect(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    if (this.phase !== 'playing' && this.phase !== 'ended') {
      this.remove(id);
      return;
    }
    p.link = null;
    p.inputs = [];
    log('match.drop', { code: this.code, player: id, phase: this.phase });
    p.dropTimer = setTimeout(() => this.remove(id), TUNING.net.reconnectGraceMs);
  }

  /** Reattaches a returning player and resends the match start with their current state. */
  reconnect(id: string, link: PlayerLink): boolean {
    const p = this.players.get(id);
    const sp = this.sim?.players.get(id);
    if (!p || !sp || (this.phase !== 'playing' && this.phase !== 'ended')) return false;
    if (p.dropTimer) clearTimeout(p.dropTimer);
    p.dropTimer = null;
    p.link = link;
    log('match.rejoin', { code: this.code, player: id, phase: this.phase });
    link.send({
      t: 'matchStart',
      seed: this.seed,
      you: { id, state: sp.state },
      ackSeq: sp.ackSeq,
    });
    if (this.ending) link.send(this.ending);
    return true;
  }

  /** After the match: once every player asks, start again on a new building. */
  rematch(id: string): void {
    if (this.phase !== 'ended' || !this.players.has(id)) return;
    this.rematchVotes.add(id);
    this.maybeRematch();
  }

  /** Once everyone still here has asked, start again on a new building. */
  private maybeRematch(): void {
    if (this.draining) return this.broadcastEnd();
    const n = this.players.size;
    if (n >= this.minPlayers && [...this.players.keys()].every((id) => this.rematchVotes.has(id))) {
      ({ seed: this.seed, itemSeed: this.itemSeed } = this.newSeeds());
      this.start();
    } else {
      this.broadcastEnd();
    }
  }

  isDisconnected(id: string): boolean {
    const p = this.players.get(id);
    return !!p && p.link === null;
  }

  close(reason = 'shutdown'): void {
    if (this.phase === 'closed') return;
    log('match.close', { code: this.code, reason, players: this.players.size });
    this.phase = 'closed';
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    for (const p of this.players.values()) if (p.dropTimer) clearTimeout(p.dropTimer);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.onClose();
  }

  private start(): void {
    this.phase = 'playing';
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.startedAt = Date.now();
    log('match.start', { code: this.code, players: this.players.size, solo: this.solo });
    this.ending = null;
    this.rematchVotes.clear();
    const timerSeconds = this.timerMinutes * 60;
    const sim = new MatchSim(this.seed, this.itemSeed, timerSeconds ? { timerSeconds } : {});
    this.sim = sim;
    for (const p of this.players.values()) {
      p.inputs = [];
      const sp = sim.addPlayer(p.id, p.avatar);
      p.link?.send({
        t: 'matchStart',
        seed: this.seed,
        you: { id: p.id, state: sp.state },
        ackSeq: 0,
      });
    }
    this.timer = setInterval(() => this.step(), 1000 / TUNING.net.tickHz);
  }

  /**
   * One server tick. Public so tests can drive it without timers. A bug in
   * the rules stops this match only: it is logged, the players are told, and
   * the server keeps running every other match.
   */
  step(): void {
    try {
      this.tick();
    } catch (err) {
      logError('match.crash', err, { code: this.code, tick: this.sim?.tick ?? 0 });
      for (const p of this.players.values())
        p.link?.send({
          t: 'error',
          message: 'The match hit a bug and had to stop. Sorry! Reload to play again.',
        });
      this.close('crash');
    }
  }

  private tick(): void {
    const sim = this.sim;
    if (this.phase !== 'playing' || !sim) return;
    for (const p of this.players.values()) {
      const n = Math.min(p.inputs.length, TUNING.net.maxInputsPerTick);
      for (const cmd of p.inputs.splice(0, n)) sim.applyInput(p.id, cmd);
    }
    sim.step();
    const { tickHz, snapshotHz } = TUNING.net;
    const t = sim.tick;
    if (Math.floor((t * snapshotHz) / tickHz) !== Math.floor(((t - 1) * snapshotHz) / tickHz)) {
      for (const p of this.players.values()) {
        if (!p.link) continue;
        const snap = sim.snapshotFor(p.id);
        if (snap) p.link.send(snap);
      }
    }
    if (sim.result) this.end();
  }

  private end(): void {
    const sim = this.sim!;
    this.phase = 'ended';
    log('match.end', {
      code: this.code,
      reason: sim.result?.reason,
      winner: sim.result?.winner ?? null,
      players: this.players.size,
      seconds: Math.round((Date.now() - this.startedAt) / 1000),
    });
    this.armIdle(TUNING.net.endedIdleMs, 'results idle');
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // A last snapshot so everyone sees the final moment and any pending messages.
    for (const p of this.players.values()) {
      const snap = sim.snapshotFor(p.id);
      if (snap && p.link) p.link.send(snap);
    }
    this.broadcastEnd();
    this.onEnd();
  }

  private broadcastEnd(): void {
    const sim = this.sim;
    if (!sim?.result) return;
    this.ending = {
      t: 'matchEnd',
      winner: sim.result.winner,
      reason: sim.result.reason,
      scores: [...sim.players.values()].map((p) => ({
        id: p.id,
        avatar: p.avatar,
        mcguffins: sim.mcguffinCount(p),
      })),
      rematch: [...this.rematchVotes],
    };
    for (const p of this.players.values()) p.link?.send(this.ending);
  }

  private broadcastLobby(): void {
    const msg: ServerMessage = {
      t: 'lobbyState',
      code: this.code,
      solo: this.solo,
      timerMinutes: this.timerMinutes,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        avatar: p.avatar,
        ready: p.ready,
      })),
    };
    for (const p of this.players.values()) p.link?.send(msg);
  }
}
