import type { EffectTimes } from '../content/effects.ts';
import type { AvatarId } from '../content/avatars.ts';
import type { Item, ItemKind } from '../content/items.ts';
import type { WeaponKind } from '../content/weapons.ts';
import type { TrapKind, TrapLevel } from '../content/traps.ts';
import type { InputCommand, MoverState } from '../sim/movement.ts';
import type { Vec3 } from '../util/math.ts';

export const PROTOCOL_VERSION = 16;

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
  /** Match length in minutes; 0 or missing means no timer. */
  timerMinutes?: number;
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
export type ActionKind =
  | 'use'
  | 'useKey'
  | 'equip'
  | 'craft'
  | 'placeTrap'
  | 'cancelPlacement'
  | 'useScanner'
  | 'disarm'
  | 'pickPress'
  | 'cancelBusy';
export interface ActionMsg {
  t: 'action';
  kind: ActionKind;
  /** For equip: the weapon item to hold, or null for fists. For placeTrap: the trap item. */
  itemId?: number | null;
  /** For craft: the ids of the 2-3 parts to build a trap from. */
  parts?: number[];
  /** For pickPress: seconds since picking started, by your clock. */
  time?: number;
}
/** Test servers only: puts an item in your bag. */
export interface DebugGiveMsg {
  t: 'debugGive';
  kind: ItemKind;
}
/** Test servers only: moves you to a spot. */
export interface DebugTeleportMsg {
  t: 'debugTeleport';
  pos: Vec3;
}
/** After a match ends: play again with the same players on a new building. */
export interface RematchMsg {
  t: 'rematch';
}
export interface PingMsg {
  t: 'ping';
  clientTime: number;
}

export type ClientMessage =
  | HelloMsg
  | CreateMatchMsg
  | JoinMatchMsg
  | ReadyMsg
  | InputMsg
  | ActionMsg
  | DebugGiveMsg
  | DebugTeleportMsg
  | RematchMsg
  | PingMsg;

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
  timerMinutes: number;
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

export type SoundKind =
  | 'kick'
  | 'doorBreak'
  | 'gunshot'
  | 'punch'
  | 'arming'
  | 'snap'
  | 'beep'
  | 'explosion'
  | 'extinguisher'
  | 'cluck'
  | 'fart';

export type GameEvent =
  | { t: 'message'; text: string }
  /** room is the room the sound came from (-1 if unknown). */
  | { t: 'sound'; sound: SoundKind; room: number }
  /** A shot you can see, for tracers and muzzle flashes. */
  | { t: 'shot'; by: string; weapon: WeaponKind; from: Vec3; to: Vec3 }
  /** You took damage; fromYaw is the direction it came from. */
  | { t: 'hurt'; amount: number; fromYaw: number }
  /** A blast you can see. */
  | { t: 'explosion'; pos: Vec3; radius: number; kind: ExplosionKind }
  /** Your attack landed. */
  | { t: 'hitConfirm'; amount: number }
  | { t: 'died'; by: string | null }
  | { t: 'killed'; victim: string }
  | { t: 'respawned' };

/** A dead player's dropped bag, where you can see it. Contents stay hidden until searched. */
export interface BagState {
  id: number;
  pos: Vec3;
}

/** Your own status. */
export interface SelfStatus {
  hp: number;
  dead: boolean;
  /** Seconds until respawn while dead. */
  respawnIn: number;
  /** Item id of the held weapon, null for fists. */
  equipped: number | null;
  /** Seconds left stuck in a snare. */
  snared: number;
  /** Seconds left on each status effect (0 = none). */
  effects: EffectTimes;
  /** Door chosen for a door gun, waiting for you to pick the furniture to mount it on. */
  placing: { itemId: number; door: number } | null;
  /**
   * With a mcguffin detector: the nearest mcguffin no one carries, as a world
   * yaw to face it, metres away across the floor, and floors up (+) or down (-).
   */
  detector: { yaw: number; dist: number; floors: number } | null;
}

export type BusyKind = 'kick' | 'arm' | 'pick' | 'disarm';

/** A trap you know about: your own, or one your scanner revealed. */
export interface TrapState {
  id: number;
  kind: TrapKind;
  level: TrapLevel;
  /** Anvil: the door it hangs over. */
  door: number | null;
  /** Bear trap: its rug. Propane: its drawer, cabinet or safe. */
  furniture: number | null;
  /** Proximity mine: where it is stuck on the wall. */
  pos: Vec3 | null;
  /** Proximity mine: the wall's outward direction, into the room. */
  normal: { x: number; z: number } | null;
  /** Yours (you always see your own). */
  mine: boolean;
}
export interface EntityState {
  id: string;
  avatar: AvatarId;
  pos: Vec3;
  yaw: number;
  dead: boolean;
  weapon: WeaponKind;
  /** Seconds left on each status effect, for showing fire, stun and so on. */
  effects: EffectTimes;
}
export type ExplosionKind = 'propane' | 'mine' | 'rocket' | 'chicken';
export type ProjectileKind = 'rocket' | 'web' | 'egg' | 'proxMine';
export type HazardKind = 'web' | 'gas';
export interface HazardState {
  id: number;
  kind: HazardKind;
  pos: Vec3;
  radius: number;
}
export interface ChickenState {
  id: number;
  pos: Vec3;
  yaw: number;
}
export interface ProjectileState {
  id: number;
  kind: ProjectileKind;
  pos: Vec3;
  vel: Vec3;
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
  busy: {
    kind: BusyKind;
    progress: number;
    /** While picking a lock: the rings, how many are set, and seconds since you started. */
    pick?: { rings: { phase: number; speed: number }[]; done: number; elapsed: number };
  } | null;
  /** Things that happened to you since the last snapshot. */
  events: GameEvent[];
  me: SelfStatus;
  bags: BagState[];
  traps: TrapState[];
  /** Opened containers in rooms you can see, with what is still inside (drawn at containerItemSpot). */
  openContainers: OpenContainerState[];
  /** Where each mcguffin is, for the map. The opponent's position is never given. */
  mcguffins: McguffinState[];
  /** Things in flight in rooms you can see (rockets, webs, eggs). */
  projectiles: ProjectileState[];
  /** Web patches and gas clouds in rooms you can see. */
  hazards: HazardState[];
  /** Chickens running around rooms you can see. */
  chickens: ChickenState[];
  /** Seconds left on the match timer, or null when there is none. */
  timeLeft: number | null;
}
export interface OpenContainerState {
  furnitureId: number;
  items: { id: number; kind: ItemKind }[];
}
export interface McguffinState {
  kind: ItemKind;
  /** The room it lies in, or null while someone carries it. */
  room: number | null;
  holder: 'you' | 'opponent' | null;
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

export type EndReason = 'escaped' | 'time';
export interface MatchEndMsg {
  t: 'matchEnd';
  /** Null for a draw. */
  winner: string | null;
  reason: EndReason;
  scores: { id: string; avatar: AvatarId; mcguffins: number }[];
  /** Players who have asked for a rematch. */
  rematch: string[];
}

export type ServerMessage =
  WelcomeMsg | LobbyStateMsg | MatchStartMsg | SnapshotMsg | MatchEndMsg | ErrorMsg | PongMsg;
