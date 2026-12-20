import type { AvatarId } from '../content/avatars.ts';
import type { Item, ItemKind } from '../content/items.ts';
import type { InputCommand, MoverState } from '../sim/movement.ts';
import type { Vec3 } from '../util/math.ts';

export const PROTOCOL_VERSION = 4;

// ---- Client to server ----

export interface HelloMsg {
  t: 'hello';
  protocol: number;
  /** Session token from an earlier welcome, to rejoin a match after a dropped connection. */
  token?: string;
}
export interface CreateMatchMsg {
  t: 'createMatch';
  avatar: AvatarId;
  /** Starts immediately with one player. */
  solo: boolean;
  /** Fixed seeds, honoured only by a server started for tests. */
  seed?: number;
  itemSeed?: number;
}
export interface JoinMatchMsg {
  t: 'joinMatch';
  code: string;
  avatar: AvatarId;
}
export interface ReadyMsg {
  t: 'ready';
}
export interface InputMsg {
  t: 'input';
  cmds: InputCommand[];
}
/** Discrete requests. The server decides what they hit, from its own copy of your position and aim. */
export type ActionKind = 'use' | 'useKey';
export interface ActionMsg {
  t: 'action';
  kind: ActionKind;
}
export interface PingMsg {
  t: 'ping';
  clientTime: number;
}

export type ClientMessage =
  HelloMsg | CreateMatchMsg | JoinMatchMsg | ReadyMsg | InputMsg | ActionMsg | PingMsg;

// ---- Server to client ----

export interface WelcomeMsg {
  t: 'welcome';
  playerId: string;
  build: string;
  /** Keep this and send it in hello to rejoin. */
  token: string;
  /** True when this connection was reattached to a match in progress (matchStart follows). */
  resumed: boolean;
}
export interface LobbyPlayer {
  id: string;
  avatar: AvatarId;
  ready: boolean;
}
export interface LobbyStateMsg {
  t: 'lobbyState';
  code: string;
  solo: boolean;
  players: LobbyPlayer[];
}
export interface MatchStartMsg {
  t: 'matchStart';
  /** The building is generated from this on both sides (generateBuilding). */
  seed: number;
  you: { id: string; state: MoverState };
  /** Last input seq applied for you (non-zero when rejoining). */
  ackSeq: number;
}
export interface DoorState {
  id: number;
  open: boolean;
  locked: boolean;
  /** Kicked in: permanently open, cannot be closed or locked. */
  broken: boolean;
}

/** An item lying on the floor where you can see it. */
export interface FloorItemState {
  id: number;
  kind: ItemKind;
  pos: Vec3;
}

export type SoundKind = 'kick' | 'doorBreak';

export type GameEvent =
  | { t: 'message'; text: string }
  /** room is the room the sound came from (-1 if unknown). */
  | { t: 'sound'; sound: SoundKind; room: number }
  | { t: 'searched'; furnitureId: number; found: ItemKind[] };

export type BusyKind = 'search' | 'safe' | 'kick';
export interface EntityState {
  id: string;
  avatar: AvatarId;
  pos: Vec3;
  yaw: number;
}
export interface SnapshotMsg {
  t: 'snapshot';
  tick: number;
  /** Highest input seq the server has applied for you. */
  ackSeq: number;
  you: MoverState;
  /** Other players you can currently see. */
  others: EntityState[];
  /** Doors of the room you are in. */
  doors: DoorState[];
  inventory: Item[];
  /** Items on the floor in rooms you can see. */
  floorItems: FloorItemState[];
  /** A timed action in progress, if any. */
  busy: { kind: BusyKind; progress: number } | null;
  /** Things that happened to you since the last snapshot. */
  events: GameEvent[];
}
export interface ErrorMsg {
  t: 'error';
  message: string;
}
export interface PongMsg {
  t: 'pong';
  clientTime: number;
  serverTime: number;
}

export type ServerMessage =
  WelcomeMsg | LobbyStateMsg | MatchStartMsg | SnapshotMsg | ErrorMsg | PongMsg;
