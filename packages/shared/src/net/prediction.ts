import {
  stepMovement,
  type InputCommand,
  type MovementEnv,
  type MoverState,
} from '../sim/movement.ts';

/**
 * Client-side prediction for your own player. Inputs are applied locally right
 * away; when the server acknowledges a sequence number, its authoritative state
 * is taken and the still-unacknowledged inputs are replayed on top.
 */
export class Predictor {
  private pending: InputCommand[] = [];
  private _state: MoverState;
  /** Size of the last correction, metres. Useful for debugging and tests. */
  lastCorrection = 0;

  constructor(
    initial: MoverState,
    private readonly env: MovementEnv,
  ) {
    this._state = initial;
  }

  get state(): MoverState {
    return this._state;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  /** Applies a local input now and remembers it until the server acknowledges it. */
  apply(cmd: InputCommand): MoverState {
    this.pending.push(cmd);
    this._state = stepMovement(this._state, cmd, this.env);
    return this._state;
  }

  /** Rebases on the server's state for ackSeq and replays everything newer. */
  reconcile(server: MoverState, ackSeq: number): MoverState {
    const before = this._state.pos;
    this.pending = this.pending.filter((c) => c.seq > ackSeq);
    let s = server;
    for (const c of this.pending) s = stepMovement(s, c, this.env);
    this.lastCorrection = Math.hypot(s.pos.x - before.x, s.pos.y - before.y, s.pos.z - before.z);
    this._state = s;
    return s;
  }
}
