import { FURNITURE } from '../content/furniture.ts';
import { ITEMS, type Item } from '../content/items.ts';
import { TUNING } from '../content/tuning.ts';
import type {
  BusyKind,
  DoorState,
  EntityState,
  FloorItemState,
  GameEvent,
  SnapshotMsg,
  SoundKind,
} from '../protocol/messages.ts';
import type { AvatarId } from '../content/avatars.ts';
import { Rng } from '../util/rng.ts';
import type { Vec3 } from '../util/math.ts';
import {
  BUILDING_WIDTH,
  buildingCollision,
  doorsOfRoom,
  generateBuilding,
  roomAt,
  setDoorSolid,
  type Building,
  type DoorInfo,
  type FurnitureInfo,
} from '../world/building.ts';
import type { BoxCollisionWorld } from '../world/collision.ts';
import { findTarget } from './interact.ts';
import { placeItems, type FloorItem } from './items.ts';
import {
  newMover,
  stepMovement,
  type InputCommand,
  type MovementEnv,
  type MoverState,
} from './movement.ts';

interface Busy {
  kind: BusyKind;
  startTick: number;
  endTick: number;
  startPos: Vec3;
  door?: DoorInfo;
  furniture?: FurnitureInfo;
}

export interface SimPlayer {
  id: string;
  avatar: AvatarId;
  state: MoverState;
  ackSeq: number;
  inventory: Item[];
  busy: Busy | null;
  /** Events waiting for this player's next snapshot. */
  events: GameEvent[];
}

interface DoorRuntime {
  open: boolean;
  locked: boolean;
  broken: boolean;
}

/**
 * All match rules: movement, doors, items, timed actions, and what each player
 * is allowed to know. Pure and deterministic given the seeds and the sequence
 * of calls; the server wraps it with networking and timers.
 */
export class MatchSim {
  readonly building: Building;
  readonly collision: BoxCollisionWorld;
  readonly env: MovementEnv;
  readonly players = new Map<string, SimPlayer>();
  readonly doors: DoorRuntime[];
  /** Furniture id -> hidden contents. */
  readonly containers: Map<number, Item[]>;
  floorItems: FloorItem[];
  tick = 0;
  private readonly rng: Rng;
  private nextItemId: number;

  constructor(
    readonly seed: number,
    itemSeed: number,
  ) {
    this.building = generateBuilding(seed);
    this.collision = buildingCollision(this.building);
    this.env = { collision: this.collision, ladders: this.building.ladders };
    const layout = placeItems(this.building, itemSeed);
    this.containers = layout.containers;
    this.floorItems = layout.floor;
    this.nextItemId = layout.nextItemId;
    this.rng = new Rng(itemSeed ^ 0x5bd1e995);
    this.doors = this.building.doors.map((d) => ({
      open: false,
      locked: layout.lockedDoors.includes(d.id),
      broken: false,
    }));
  }

  addPlayer(id: string, avatar: AvatarId): SimPlayer {
    const b = this.building;
    const spawn = b.spawns[this.players.size % b.spawns.length]!;
    // Face a door of the spawn room.
    const door = doorsOfRoom(b, roomAt(spawn))[0];
    const c = door
      ? { x: (door.box.min.x + door.box.max.x) / 2, z: (door.box.min.z + door.box.max.z) / 2 }
      : { x: BUILDING_WIDTH / 2, z: BUILDING_WIDTH / 2 };
    const yaw = Math.atan2(-(c.x - spawn.x), -(c.z - spawn.z));
    const p: SimPlayer = {
      id,
      avatar,
      state: newMover(spawn, yaw),
      ackSeq: 0,
      inventory: [],
      busy: null,
      events: [],
    };
    this.players.set(id, p);
    return p;
  }

  applyInput(id: string, cmd: InputCommand): void {
    const p = this.players.get(id);
    if (!p) return;
    p.state = stepMovement(p.state, cmd, this.env);
    p.ackSeq = cmd.seq;
  }

  // ---- Doors ----

  setDoorOpen(d: DoorInfo, open: boolean): void {
    this.doors[d.id]!.open = open;
    this.syncDoor(d);
  }

  private syncDoor(d: DoorInfo): void {
    const s = this.doors[d.id]!;
    setDoorSolid(this.collision, d, s.open || s.broken);
  }

  private someoneInDoorway(d: DoorInfo): boolean {
    const r = TUNING.player.radius;
    for (const q of this.players.values()) {
      const p = q.state.pos;
      if (
        p.x + r > d.box.min.x &&
        p.x - r < d.box.max.x &&
        p.z + r > d.box.min.z &&
        p.z - r < d.box.max.z &&
        p.y < d.box.max.y &&
        p.y + TUNING.player.height > d.box.min.y
      ) {
        return true;
      }
    }
    return false;
  }

  // ---- Actions ----

  /** E: open or close a door, kick a locked one, search a container, or pick up an item. */
  use(id: string): void {
    const p = this.players.get(id);
    if (!p || p.busy) return;
    const room = roomAt(p.state.pos);
    const floor = this.floorItems
      .filter((f) => f.room === room)
      .map((f) => ({ id: f.item.id, pos: f.pos }));
    const t = findTarget(this.building, p.state, floor);
    if (!t) return;
    if (t.kind === 'door') {
      const s = this.doors[t.door.id]!;
      if (s.broken) return this.tell(p, 'The door is smashed. It will not close.');
      if (s.locked) return this.startBusy(p, 'kick', TUNING.items.kickTime, { door: t.door });
      if (s.open && this.someoneInDoorway(t.door)) return;
      this.setDoorOpen(t.door, !s.open);
      return;
    }
    if (t.kind === 'furniture') {
      const safe = FURNITURE[t.furniture.kind].container === 'safe';
      const time = safe ? TUNING.items.safeTime : TUNING.items.searchTime;
      return this.startBusy(p, safe ? 'safe' : 'search', time, { furniture: t.furniture });
    }
    const i = this.floorItems.findIndex((f) => f.item.id === t.itemId);
    if (i < 0) return;
    if (p.inventory.length >= TUNING.items.bagSize) return this.tell(p, 'Your bag is full.');
    const [taken] = this.floorItems.splice(i, 1);
    p.inventory.push(taken!.item);
    this.tell(p, `Picked up: ${ITEMS[taken!.item.kind].name}.`);
  }

  /** F: lock or unlock the door you face with a key. */
  useKey(id: string): void {
    const p = this.players.get(id);
    if (!p || p.busy) return;
    const key = p.inventory.find((i) => i.kind === 'key');
    if (!key) return this.tell(p, 'You have no key.');
    const t = findTarget(this.building, p.state, [], { doorsOnly: true });
    if (t?.kind !== 'door') return;
    const s = this.doors[t.door.id]!;
    if (s.broken) return this.tell(p, 'The lock is smashed.');
    if (s.open) return this.tell(p, 'Close the door first.');
    s.locked = !s.locked;
    key.uses = (key.uses ?? 1) - 1;
    const left =
      key.uses > 0
        ? `Key has ${key.uses} use${key.uses === 1 ? '' : 's'} left.`
        : 'The key snapped.';
    if (key.uses <= 0) p.inventory = p.inventory.filter((i) => i !== key);
    this.tell(p, `${s.locked ? 'Locked' : 'Unlocked'} the door. ${left}`);
  }

  private startBusy(
    p: SimPlayer,
    kind: BusyKind,
    seconds: number,
    target: { door?: DoorInfo; furniture?: FurnitureInfo },
  ): void {
    const ticks = Math.max(1, Math.round(seconds * TUNING.net.tickHz));
    p.busy = {
      kind,
      startTick: this.tick,
      endTick: this.tick + ticks,
      startPos: { ...p.state.pos },
      ...target,
    };
  }

  // ---- Tick ----

  /** Advances timed actions. Call once per server tick, after applying inputs. */
  step(): void {
    this.tick++;
    for (const p of this.players.values()) {
      const b = p.busy;
      if (!b) continue;
      const moved = Math.hypot(p.state.pos.x - b.startPos.x, p.state.pos.z - b.startPos.z);
      if (moved > TUNING.items.actionMoveTolerance) {
        p.busy = null;
        this.tell(p, 'Interrupted.');
        continue;
      }
      if (this.tick < b.endTick) continue;
      p.busy = null;
      if (b.door) this.finishKick(p, b.door);
      if (b.furniture) this.finishSearch(p, b.furniture);
    }
  }

  private finishKick(p: SimPlayer, d: DoorInfo): void {
    const s = this.doors[d.id]!;
    if (!s.locked || s.broken) return;
    const room = roomAt(p.state.pos);
    if (this.rng.chance(TUNING.items.kickBreakChance)) {
      s.broken = true;
      s.locked = false;
      s.open = true;
      this.syncDoor(d);
      this.tell(p, 'The door bursts open!');
      this.broadcastSound('doorBreak', room, p);
    } else {
      this.tell(p, 'The door holds. Kick again.');
      this.broadcastSound('kick', room, p);
    }
  }

  private finishSearch(p: SimPlayer, f: FurnitureInfo): void {
    const contents = this.containers.get(f.id) ?? [];
    const space = TUNING.items.bagSize - p.inventory.length;
    const taken = contents.slice(0, Math.max(0, space));
    const left = contents.slice(taken.length);
    if (left.length) this.containers.set(f.id, left);
    else this.containers.delete(f.id);
    p.inventory.push(...taken);
    p.events.push({ t: 'searched', furnitureId: f.id, found: taken.map((i) => i.kind) });
    const name = FURNITURE[f.kind].name.toLowerCase();
    if (taken.length) {
      this.tell(p, `Found in the ${name}: ${taken.map((i) => ITEMS[i.kind].name).join(', ')}.`);
    } else {
      this.tell(p, `The ${name} is empty.`);
    }
    if (left.length) this.tell(p, 'Your bag is full; some things were left behind.');
  }

  /** Loud sounds are heard everywhere in the building. */
  private broadcastSound(sound: SoundKind, room: number, except: SimPlayer): void {
    for (const q of this.players.values()) {
      if (q !== except) q.events.push({ t: 'sound', sound, room });
    }
  }

  private tell(p: SimPlayer, text: string): void {
    p.events.push({ t: 'message', text });
  }

  // ---- What each player may know ----

  /** Rooms the viewer can see into: theirs, through open or smashed doors, and through ladder hatches. */
  roomsSeenFrom(room: number): Set<number> {
    const out = new Set([room]);
    const b = this.building;
    for (const d of doorsOfRoom(b, room)) {
      const s = this.doors[d.id]!;
      if (s.open || s.broken) out.add(d.a === room ? d.b : d.a);
    }
    for (const l of b.ladders) {
      if (l.from === room) out.add(l.to);
      if (l.to === room) out.add(l.from);
    }
    return out;
  }

  /** Builds this player's snapshot and clears their pending events. */
  snapshotFor(id: string): SnapshotMsg | null {
    const p = this.players.get(id);
    if (!p) return null;
    const room = roomAt(p.state.pos);
    const seen = this.roomsSeenFrom(room);
    const others: EntityState[] = [];
    for (const q of this.players.values()) {
      if (q === p || !seen.has(roomAt(q.state.pos))) continue;
      others.push({ id: q.id, avatar: q.avatar, pos: q.state.pos, yaw: q.state.yaw });
    }
    const doors: DoorState[] = doorsOfRoom(this.building, room).map((d) => ({
      id: d.id,
      ...this.doors[d.id]!,
    }));
    const floorItems: FloorItemState[] = this.floorItems
      .filter((f) => seen.has(f.room))
      .map((f) => ({ id: f.item.id, kind: f.item.kind, pos: f.pos }));
    const busy = p.busy
      ? {
          kind: p.busy.kind,
          progress: (this.tick - p.busy.startTick) / (p.busy.endTick - p.busy.startTick),
        }
      : null;
    const events = p.events;
    p.events = [];
    return {
      t: 'snapshot',
      tick: this.tick,
      ackSeq: p.ackSeq,
      you: p.state,
      others,
      doors,
      inventory: p.inventory.map((i) => ({ ...i })),
      floorItems,
      busy,
      events,
    };
  }

  /** Gives an item directly (tests and later systems such as loot). */
  giveItem(id: string, item: Omit<Item, 'id'>): Item | null {
    const p = this.players.get(id);
    if (!p) return null;
    const it = { ...item, id: this.nextItemId++ };
    p.inventory.push(it);
    return it;
  }
}
