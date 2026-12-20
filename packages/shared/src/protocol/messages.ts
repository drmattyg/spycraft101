import type { AvatarId } from '../content/avatars.ts';
import type { InputCommand } from '../sim/movement.ts';
import type { Vec3 } from '../util/math.ts';
import type { RoomGeometry } from '../world/room.ts';

export const PROTOCOL_VERSION = 1;

// ---- Client to server ----

export interface HelloMsg {
  t: 'hello';
  protocol: number;
}
export interface CreateMatchMsg {
  t: 'createMatch';
  avatar: AvatarId;
  /** Starts immediately with one player. */
  solo: boolean;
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
export interface PingMsg {
  t: 'ping';
  clientTime: number;
}

export type ClientMessage =
  HelloMsg | CreateMatchMsg | JoinMatchMsg | ReadyMsg | InputMsg | PingMsg;

// ---- Server to client ----

export interface WelcomeMsg {
  t: 'welcome';
  playerId: string;
  build: string;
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
  seed: number;
  room: RoomGeometry;
  you: { id: string; pos: Vec3; yaw: number };
}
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
  you: { pos: Vec3; yaw: number };
  /** Other players you can currently see. */
  others: EntityState[];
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
