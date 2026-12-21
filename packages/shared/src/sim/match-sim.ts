import { FURNITURE } from '../content/furniture.ts';
import { ITEMS, MCGUFFINS, isMcguffin, type Item, type ItemKind } from '../content/items.ts';
import { TUNING } from '../content/tuning.ts';
import type {
  BagState,
  McguffinState,
  ExplosionKind,
  ProjectileKind,
  HazardKind,
  BusyKind,
  DoorState,
  EndReason,
  EntityState,
  FloorItemState,
  GameEvent,
  SnapshotMsg,
  SoundKind,
} from '../protocol/messages.ts';
import type { AvatarId } from '../content/avatars.ts';
import { Rng } from '../util/rng.ts';
import { wrapAngle, type Vec3 } from '../util/math.ts';
import {
  BUILDING_DEPTH,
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
import { containerItemSpot } from '../world/containers.ts';
import { pointInAabb, type BoxCollisionWorld } from '../world/collision.ts';
import {
  WEAPONS,
  damageAt,
  weaponOfItem,
  type WeaponDef,
  type WeaponKind,
} from '../content/weapons.ts';
import { positionAt, rayHitsCylinder, rayHitsCylinder3 } from './combat.ts';
import { RECIPES, missingFor } from '../content/recipes.ts';
import { TRAPS, trapOfItem, type TrapDef, type TrapKind } from '../content/traps.ts';
import type { TrapState } from '../protocol/messages.ts';
import { findFurniture, findTarget, lookSpot } from './interact.ts';
import {
  EFFECTS,
  EFFECT_KINDS,
  type EffectDef,
  type EffectKind,
  type EffectTimes,
} from '../content/effects.ts';
import { makeItem, placeItems, type FloorItem } from './items.ts';
import {
  BUTTON,
  forwardOf,
  lookDir,
  newMover,
  stepMovement,
  type InputCommand,
  type MovementEnv,
  type MoverState,
} from './movement.ts';

function noEffects(): SimPlayer['effects'] {
  const e = {} as SimPlayer['effects'];
  for (const k of EFFECT_KINDS) e[k] = { until: 0, by: null, nextTick: 0 };
  return e;
}

interface Busy {
  kind: BusyKind;
  startTick: number;
  endTick: number;
  startPos: Vec3;
  door?: DoorInfo;
  furniture?: FurnitureInfo;
  bagId?: number;
  /** Picking a lock: one ring per step, all spinning; set each when its notch is at the pin. */
  pick?: { rings: PickRing[]; done: number; lastT: number };
  /** Arming a trap: the trap item and where it goes. */
  arm?: {
    itemId: number;
    kind: TrapKind;
    door: DoorInfo | null;
    furniture: FurnitureInfo | null;
    mount: FurnitureInfo | null;
    pos: Vec3 | null;
  };
  /** Disarming a floor spot (proximity mine). */
  spot?: Vec3;
}

export interface PlacedTrap {
  id: number;
  kind: TrapKind;
  owner: string;
  door: DoorInfo | null;
  furniture: FurnitureInfo | null;
  mount: FurnitureInfo | null;
  /** Where a floor trap lies. */
  pos: Vec3 | null;
  /** Tick a beeping mine goes off, or null. */
  fuseTick: number | null;
  /** Players inside a mine's trigger radius last step (it trips on someone coming close). */
  near: Set<string>;
}

/** A dead player's dropped belongings. */
export interface DroppedBag {
  id: number;
  pos: Vec3;
  room: number;
  items: Item[];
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
  hp: number;
  dead: boolean;
  respawnTick: number;
  /** Item id of the held weapon; null means fists. */
  equipped: number | null;
  /** Seconds until the next attack is allowed, counted down per movement step. */
  cooldown: number;
  /** Fire button state on the previous step, so an empty gun clicks once per pull. */
  wasFiring: boolean;
  /** Recent positions by tick, for lag compensation. */
  history: { tick: number; pos: Vec3 }[];
  /** Stuck in place until this tick. */
  snaredUntil: number;
  /** Status effects: active until a tick, who caused them, and the next damage tick. */
  effects: Record<EffectKind, { until: number; by: string | null; nextTick: number }>;
  /** Door picked for a door gun; next the mount. */
  placing: { itemId: number; door: DoorInfo } | null;
  /** Trap id -> tick until which a scanner shows it. */
  revealed: Map<number, number>;
  /** Snap traps whose rug you were standing on last step (they trigger on stepping on). */
  onTraps: Set<number>;
  /** Standing on the helipad last step, so the "you need all four" note shows once. */
  onPad: boolean;
}

export interface MatchResult {
  /** Null for a draw. */
  winner: string | null;
  reason: EndReason;
}

interface DoorRuntime {
  open: boolean;
  locked: boolean;
  broken: boolean;
  /** How hard the lock is to pick (rings = level + extraRings). */
  lockLevel: number;
}

const centreOf = (b: { min: Vec3; max: Vec3 }): Vec3 => ({
  x: (b.min.x + b.max.x) / 2,
  y: b.min.y,
  z: (b.min.z + b.max.z) / 2,
});

/** A lockpick ring: notch angle at t = phase + speed * t; it lines up with the pin at angle 0. */
export interface PickRing {
  phase: number;
  speed: number;
}

/** Notch angle of a ring at a time since picking started, wrapped to [-PI, PI). */
export function ringAngle(r: PickRing, t: number): number {
  return wrapAngle(r.phase + r.speed * t);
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
  bags: DroppedBag[] = [];
  traps: PlacedTrap[] = [];
  tick = 0;
  /** Set once the match is decided; nothing changes after that. */
  result: MatchResult | null = null;
  /** Tick at which the timer runs out, or null with no timer. */
  readonly endTick: number | null;
  private readonly rng: Rng;
  private nextItemId: number;

  constructor(
    readonly seed: number,
    itemSeed: number,
    opts: { timerSeconds?: number } = {},
  ) {
    this.endTick = opts.timerSeconds ? Math.round(opts.timerSeconds * TUNING.net.tickHz) : null;
    this.building = generateBuilding(seed);
    this.collision = buildingCollision(this.building);
    this.env = { collision: this.collision, ladders: this.building.ladders };
    const layout = placeItems(this.building, itemSeed);
    this.containers = layout.containers;
    this.floorItems = layout.floor;
    this.nextItemId = layout.nextItemId;
    this.rng = new Rng(itemSeed ^ 0x5bd1e995);
    this.doors = this.building.doors.map((d) => {
      const locked = layout.lockedDoors.includes(d.id);
      return {
        open: false,
        locked,
        broken: false,
        lockLevel: locked ? 1 + this.rng.int(TUNING.items.maxLockLevel) : 0,
      };
    });
  }

  addPlayer(id: string, avatar: AvatarId): SimPlayer {
    const b = this.building;
    const spawn = b.spawns[this.players.size % b.spawns.length]!;
    // Face a door of the spawn room.
    const door = doorsOfRoom(b, roomAt(spawn))[0];
    const c = door
      ? { x: (door.box.min.x + door.box.max.x) / 2, z: (door.box.min.z + door.box.max.z) / 2 }
      : { x: BUILDING_WIDTH / 2, z: BUILDING_DEPTH / 2 };
    const yaw = Math.atan2(-(c.x - spawn.x), -(c.z - spawn.z));
    const p: SimPlayer = {
      id,
      avatar,
      state: newMover(spawn, yaw),
      ackSeq: 0,
      inventory: [],
      busy: null,
      events: [],
      hp: TUNING.combat.maxHp,
      dead: false,
      respawnTick: 0,
      equipped: null,
      cooldown: 0,
      wasFiring: false,
      history: [{ tick: this.tick, pos: { ...spawn } }],
      snaredUntil: 0,
      effects: noEffects(),
      placing: null,
      revealed: new Map(),
      onTraps: new Set(),
      onPad: false,
    };
    this.players.set(id, p);
    return p;
  }

  applyInput(id: string, cmd: InputCommand): void {
    const p = this.players.get(id);
    if (!p) return;
    p.ackSeq = cmd.seq;
    if (p.dead || this.result) return;
    const stuck = this.tick < p.snaredUntil || this.affectedBy(p, (d) => d.roots);
    const move = stuck ? { ...cmd, moveX: 0, moveZ: 0, buttons: cmd.buttons & ~BUTTON.jump } : cmd;
    p.state = stepMovement(p.state, move, this.env);
    p.cooldown = Math.max(0, p.cooldown - 1 / TUNING.net.moveStepHz);
    const firing = (cmd.buttons & BUTTON.fire) !== 0;
    if (firing && p.cooldown <= 0 && !p.busy && !this.affectedBy(p, (d) => d.disarms))
      this.attack(p, cmd.viewTick ?? this.tick, !p.wasFiring);
    p.wasFiring = firing;
  }

  // ---- Combat ----

  heldWeapon(p: SimPlayer): WeaponKind {
    const item = p.equipped === null ? undefined : p.inventory.find((i) => i.id === p.equipped);
    return (item && weaponOfItem(item.kind)) || 'fists';
  }

  /** Switch to a weapon in your bag, or fists with null. */
  equip(id: string, itemId: number | null): void {
    const p = this.players.get(id);
    if (!p || p.dead) return;
    if (itemId === null) {
      p.equipped = null;
      return;
    }
    const item = p.inventory.find((i) => i.id === itemId);
    if (item && weaponOfItem(item.kind)) p.equipped = item.id;
  }

  private attack(p: SimPlayer, viewTick: number, freshPull: boolean): void {
    const kind = this.heldWeapon(p);
    const w: WeaponDef = WEAPONS[kind];
    const item = p.inventory.find((i) => i.id === p.equipped);
    if (w.mode !== 'melee' && item) {
      if ((item.uses ?? 0) <= 0) {
        const box = p.inventory.find((i) => i.kind === 'ammo');
        if (box) {
          p.inventory = p.inventory.filter((i) => i !== box);
          item.uses = (ITEMS[item.kind] as { uses?: number }).uses ?? 0;
          p.cooldown = TUNING.combat.reloadSeconds;
          this.tell(p, `Reloaded the ${w.name.toLowerCase()}.`);
        } else if (freshPull) {
          p.cooldown = w.cooldown;
          this.tell(p, 'Click. Out of ammo.');
        }
        return;
      }
      item.uses = (item.uses ?? 0) - 1;
    }
    p.cooldown = w.cooldown;
    // Rewind everyone else to what this player was looking at.
    const earliest = this.tick - TUNING.combat.maxRewindSeconds * TUNING.net.tickHz;
    const at = Math.min(this.tick, Math.max(earliest, viewTick));
    const targets = [...this.players.values()]
      .filter((q) => q !== p && !q.dead)
      .map((q) => ({ q, pos: positionAt(q.history, at) ?? q.state.pos }));
    const origin = { ...p.state.pos, y: p.state.pos.y + TUNING.combat.rayHeight };
    const shooterRoom = roomAt(p.state.pos);

    if (w.projectile) {
      const d = lookDir(p.state.yaw, p.state.pitch);
      const v = w.projectile.speed;
      this.projectiles.push({
        id: this.nextItemId++,
        kind: w.projectile.kind,
        weapon: kind,
        owner: p.id,
        pos: { ...origin },
        vel: { x: d.x * v, y: d.y * v, z: d.z * v },
        dieTick: this.tick + Math.round(w.projectile.lifeSeconds * TUNING.net.tickHz),
      });
      this.noise(p, 'gunshot', shooterRoom, w.noiseRooms);
      return;
    }

    if (w.mode === 'melee') {
      const f = forwardOf(p.state.yaw);
      let best: { q: SimPlayer; dist: number } | null = null;
      for (const { q, pos } of targets) {
        const dx = pos.x - p.state.pos.x;
        const dz = pos.z - p.state.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > w.range + TUNING.player.radius || Math.abs(pos.y - p.state.pos.y) > 1) continue;
        if (dist > 1e-6 && (dx * f.x + dz * f.z) / dist < w.arc) continue;
        const wall = this.collision.raycast(origin, { x: dx, y: 0, z: dz }, dist);
        if (wall && wall.distance < dist - TUNING.player.radius) continue;
        if (!best || dist < best.dist) best = { q, dist };
      }
      this.noise(p, 'punch', shooterRoom, w.noiseRooms);
      if (best) this.damage(best.q, w.damage, p);
      return;
    }

    const hits = new Map<SimPlayer, number>();
    for (let i = 0; i < w.pellets; i++) {
      const yaw = p.state.yaw + (this.rng.next() * 2 - 1) * w.spread;
      const d = lookDir(yaw, p.state.pitch);
      const wall = this.collision.raycast(origin, d, w.range);
      let end = wall ? wall.distance : w.range;
      let victim: SimPlayer | null = null;
      for (const { q, pos } of targets) {
        const t = rayHitsCylinder3(origin, d, pos);
        if (t !== null && t < end) {
          end = t;
          victim = q;
        }
      }
      const chicken = this.chickenOnRay(origin, d, end);
      if (chicken) {
        end = chicken.t;
        victim = null;
        this.popChicken(chicken.c, p.id);
      }
      if (victim) hits.set(victim, (hits.get(victim) ?? 0) + damageAt(w, end));
      const to = { x: origin.x + d.x * end, y: origin.y + d.y * end, z: origin.z + d.z * end };
      if (w.cloud && i === 0) {
        const back = Math.max(0, end - 0.3);
        this.addHazard('gas', p.id, {
          x: origin.x + d.x * back,
          y: p.state.pos.y,
          z: origin.z + d.z * back,
        });
      }
      if (i === 0 || victim) this.showShot(p, kind, origin, to);
    }
    this.noise(p, 'gunshot', shooterRoom, w.noiseRooms);
    if (w.cloud) this.noise(p, 'fart', shooterRoom, w.noiseRooms);
    for (const [q, amount] of hits) {
      if (amount > 0) this.damage(q, amount, p);
      if (w.onHit && !q.dead) this.applyEffect(q.id, w.onHit.effect, p.id, w.onHit.seconds);
    }
  }

  /** What a projectile does where it lands. */
  private land(pr: MatchSim['projectiles'][number], victim: SimPlayer | null): void {
    const w: WeaponDef = WEAPONS[pr.weapon];
    if (pr.kind === 'rocket') {
      return this.blast(pr.pos, roomAt(pr.pos), {
        radius: w.projectile!.blastRadius,
        damage: w.damage,
        effect: w.onHit ?? null,
        owner: pr.owner,
        kind: 'rocket',
      });
    }
    if (pr.kind === 'web') {
      if (victim && w.onHit)
        return this.applyEffect(victim.id, w.onHit.effect, pr.owner, w.onHit.seconds);
      return this.addHazard('web', pr.owner, pr.pos);
    }
    // An egg: a chicken hatches where it lands (at the feet of whoever it hit).
    this.hatch(victim ? victim.state.pos : pr.pos);
  }

  // ---- Hazards and chickens ----

  private addHazard(kind: HazardKind, owner: string, at: Vec3): void {
    const H = TUNING.hazards;
    const room = roomAt(at);
    if (room < 0) return;
    const seconds = kind === 'web' ? H.webSeconds : H.gasSeconds;
    this.hazards.push({
      id: this.nextItemId++,
      kind,
      owner,
      pos: { ...at },
      radius: kind === 'web' ? H.webRadius : H.gasRadius,
      room,
      untilTick: this.tick + Math.round(seconds * TUNING.net.tickHz),
      hit: new Set(),
    });
  }

  /** Webs stick the first spy to touch them, then are gone; gas makes everyone inside woozy. */
  private stepHazards(): void {
    for (const h of [...this.hazards]) {
      if (this.tick >= h.untilTick) {
        this.hazards = this.hazards.filter((x) => x !== h);
        continue;
      }
      for (const q of this.players.values()) {
        if (q.dead || roomAt(q.state.pos) !== h.room) continue;
        const d = Math.hypot(q.state.pos.x - h.pos.x, q.state.pos.z - h.pos.z);
        if (d > h.radius + TUNING.player.radius) continue;
        if (h.kind === 'web') {
          if (Math.abs(h.pos.y - q.state.pos.y) > TUNING.player.height + 0.2) continue;
          this.applyEffect(q.id, 'webbed', h.owner);
          this.hazards = this.hazards.filter((x) => x !== h);
          break;
        }
        if (h.hit.has(q.id)) continue;
        h.hit.add(q.id);
        this.applyEffect(q.id, 'woozy', h.owner);
      }
    }
  }

  private hatch(at: Vec3): void {
    const C = TUNING.critters;
    const room = roomAt(at);
    const r = this.building.rooms[room];
    if (!r) return;
    if (this.chickens.length >= C.maxChickens) this.chickens.shift();
    const m = 0.4;
    const pos = {
      x: Math.min(r.bounds.max.x - m, Math.max(r.bounds.min.x + m, at.x)),
      y: r.bounds.min.y,
      z: Math.min(r.bounds.max.z - m, Math.max(r.bounds.min.z + m, at.z)),
    };
    this.chickens.push({
      id: this.nextItemId++,
      pos,
      yaw: this.rng.next() * Math.PI * 2 - Math.PI,
      room,
      dieTick: this.tick + Math.round(C.chickenLifeSeconds * TUNING.net.tickHz),
    });
    for (const q of this.players.values()) {
      if (this.roomDistance(room, roomAt(q.state.pos)) <= 1)
        q.events.push({ t: 'sound', sound: 'cluck', room });
    }
  }

  /** Chickens wander their room, turning at random and away from walls and furniture. */
  private stepChickens(): void {
    const C = TUNING.critters;
    const step = C.chickenSpeed / TUNING.net.tickHz;
    for (const c of [...this.chickens]) {
      if (this.tick >= c.dieTick) {
        this.chickens = this.chickens.filter((x) => x !== c);
        continue;
      }
      if (this.rng.chance(C.chickenTurnChance))
        c.yaw = wrapAngle(c.yaw + (this.rng.next() - 0.5) * 2);
      const f = forwardOf(c.yaw);
      const next = { x: c.pos.x + f.x * step, y: c.pos.y, z: c.pos.z + f.z * step };
      const b = this.building.rooms[c.room]!.bounds;
      const m = C.chickenRadius + 0.1;
      const inside =
        next.x > b.min.x + m &&
        next.x < b.max.x - m &&
        next.z > b.min.z + m &&
        next.z < b.max.z - m;
      if (!inside || this.collision.overlap(next, C.chickenRadius, C.chickenHeight)) {
        c.yaw = wrapAngle(c.yaw + Math.PI + (this.rng.next() - 0.5));
        continue;
      }
      c.pos = next;
    }
  }

  private chickenOnRay(
    origin: Vec3,
    dir: Vec3,
    maxDist: number,
  ): { c: MatchSim['chickens'][number]; t: number } | null {
    const C = TUNING.critters;
    let best: { c: MatchSim['chickens'][number]; t: number } | null = null;
    for (const c of this.chickens) {
      const t = rayHitsCylinder3(origin, dir, c.pos, C.chickenRadius, C.chickenHeight);
      if (t !== null && t < maxDist && (!best || t < best.t)) best = { c, t };
    }
    return best;
  }

  /** A shot chicken pops: a little blast, and a cooked chicken lands where it stood. */
  private popChicken(c: MatchSim['chickens'][number], by: string): void {
    const C = TUNING.critters;
    this.chickens = this.chickens.filter((x) => x !== c);
    this.floorItems.push({
      item: makeItem(this.nextItemId++, 'cookedChicken'),
      pos: { ...c.pos },
      room: c.room,
    });
    this.blast({ ...c.pos, y: c.pos.y + 0.3 }, c.room, {
      radius: C.chickenBlastRadius,
      damage: C.chickenBlastDamage,
      effect: null,
      owner: by,
      kind: 'chicken',
    });
  }

  private eat(p: SimPlayer): void {
    const heal = TUNING.critters.cookedChickenHeal;
    p.hp = Math.min(TUNING.combat.maxHp, p.hp + heal);
    p.effects.poisoned.until = 0;
    this.tell(p, `Delicious. +${heal} HP${p.hp === TUNING.combat.maxHp ? ' (full health)' : ''}.`);
  }

  /** Rockets fly each tick and blow up on the first wall, floor or spy they meet. */
  private stepProjectiles(): void {
    const dt = 1 / TUNING.net.tickHz;
    for (const pr of [...this.projectiles]) {
      const speed = Math.hypot(pr.vel.x, pr.vel.y, pr.vel.z);
      const dir = { x: pr.vel.x / speed, y: pr.vel.y / speed, z: pr.vel.z / speed };
      const len = speed * dt;
      const wall = this.collision.raycast(pr.pos, dir, len);
      let end = wall ? wall.distance : len;
      let hit = !!wall;
      let victim: SimPlayer | null = null;
      for (const q of this.players.values()) {
        if (q.dead || q.id === pr.owner) continue;
        const t = rayHitsCylinder3(pr.pos, dir, q.state.pos);
        if (t !== null && t <= end) {
          end = t;
          hit = true;
          victim = q;
        }
      }
      // Stop just short of the wall so the blast lands in the right room.
      const back = Math.max(0, end - 0.1);
      pr.pos = {
        x: pr.pos.x + dir.x * back,
        y: pr.pos.y + dir.y * back,
        z: pr.pos.z + dir.z * back,
      };
      if (hit || this.tick >= pr.dieTick) {
        this.projectiles = this.projectiles.filter((x) => x !== pr);
        this.land(pr, victim);
      }
    }
  }

  /** Tracers go to everyone who can see the shooter's room. */
  private showShot(p: SimPlayer, weapon: WeaponKind, from: Vec3, to: Vec3): void {
    const room = roomAt(p.state.pos);
    for (const q of this.players.values()) {
      if (q === p || this.roomsSeenFrom(roomAt(q.state.pos)).has(room)) {
        q.events.push({ t: 'shot', by: p.id, weapon, from, to });
      }
    }
  }

  /** Sounds reach players within `rooms` steps through the grid (floors count as steps). */
  private noise(source: SimPlayer, sound: SoundKind, room: number, rooms: number): void {
    for (const q of this.players.values()) {
      if (q === source) continue;
      if (this.roomDistance(room, roomAt(q.state.pos)) <= rooms)
        q.events.push({ t: 'sound', sound, room });
    }
  }

  private roomDistance(a: number, b: number): number {
    const pos = (r: number) => {
      const info = this.building.rooms[r];
      return info ? [info.ix, info.iz, info.floor] : [1, 1, TUNING.building.floors];
    };
    const [ax, az, af] = pos(a);
    const [bx, bz, bf] = pos(b);
    return Math.abs(ax! - bx!) + Math.abs(az! - bz!) + Math.abs(af! - bf!);
  }

  // ---- Status effects ----

  private affectedBy(p: SimPlayer, pred: (d: EffectDef) => boolean): boolean {
    return EFFECT_KINDS.some((k) => this.tick < p.effects[k].until && pred(EFFECTS[k]));
  }

  /** Puts a status effect on a player, or makes it last longer. */
  applyEffect(
    id: string,
    kind: EffectKind,
    by: string | null,
    seconds: number = EFFECTS[kind].seconds,
  ): void {
    const p = this.players.get(id);
    if (!p || p.dead) return;
    const e = p.effects[kind];
    const hz = TUNING.net.tickHz;
    // The first second's damage lands on the next tick.
    if (this.tick >= e.until) e.nextTick = this.tick + 1;
    e.until = Math.max(e.until, this.tick + Math.round(seconds * hz));
    e.by = by;
    if (kind === 'burning')
      this.tell(p, 'You are on fire! Use a fire extinguisher (E) on the wall.');
    else this.tell(p, `${EFFECTS[kind].name}!`);
  }

  /** Damage over time, once a second per effect. */
  private tickEffects(p: SimPlayer): void {
    for (const k of EFFECT_KINDS) {
      const d = EFFECTS[k];
      const e = p.effects[k];
      if (p.dead || this.tick >= e.until || d.dps <= 0 || this.tick < e.nextTick) continue;
      e.nextTick += TUNING.net.tickHz;
      let amount = d.dps;
      if (d.floorHp !== undefined) {
        if (p.hp <= d.floorHp) {
          e.until = 0;
          continue;
        }
        amount = Math.min(amount, p.hp - d.floorHp);
      }
      this.damage(p, amount, e.by === null ? null : (this.players.get(e.by) ?? null));
    }
  }

  private effectTimes(p: SimPlayer): EffectTimes {
    const out = {} as EffectTimes;
    for (const k of EFFECT_KINDS)
      out[k] = Math.max(0, (p.effects[k].until - this.tick) / TUNING.net.tickHz);
    return out;
  }

  private extinguish(p: SimPlayer): void {
    const fire = p.effects.burning;
    if (this.tick >= fire.until)
      return this.tell(p, 'Nothing is burning. You leave it on the wall.');
    fire.until = 0;
    this.tell(p, 'Whoosh! The fire is out.');
    this.noise(p, 'extinguisher', roomAt(p.state.pos), 1);
  }

  private damage(victim: SimPlayer, raw: number, by: SimPlayer | null): void {
    if (victim.dead) return;
    const amount = Math.max(1, Math.round(raw));
    victim.hp -= amount;
    const fromYaw = by
      ? Math.atan2(-(by.state.pos.x - victim.state.pos.x), -(by.state.pos.z - victim.state.pos.z))
      : 0;
    victim.events.push({ t: 'hurt', amount, fromYaw });
    if (by && by !== victim) by.events.push({ t: 'hitConfirm', amount });
    if (victim.hp <= 0) this.kill(victim, by);
  }

  private kill(p: SimPlayer, by: SimPlayer | null): void {
    p.hp = 0;
    p.dead = true;
    p.busy = null;
    p.placing = null;
    p.snaredUntil = 0;
    p.effects = noEffects();
    p.respawnTick = this.tick + TUNING.combat.respawnSeconds * TUNING.net.tickHz;
    if (p.inventory.length) {
      this.bags.push({
        id: this.nextItemId++,
        pos: { ...p.state.pos },
        room: roomAt(p.state.pos),
        items: p.inventory,
      });
    }
    p.inventory = [];
    p.equipped = null;
    p.events.push({ t: 'died', by: by && by !== p ? by.id : null });
    if (by && by !== p) by.events.push({ t: 'killed', victim: p.id });
  }

  private respawn(p: SimPlayer): void {
    // A random room on any floor, avoiding rooms with someone in them.
    const occupied = new Set(
      [...this.players.values()].filter((q) => q !== p).map((q) => roomAt(q.state.pos)),
    );
    const rooms = this.building.rooms.filter((r) => !occupied.has(r.index));
    const r = this.rng.pick(rooms.length ? rooms : this.building.rooms);
    const pos = {
      x: (r.bounds.min.x + r.bounds.max.x) / 2,
      y: r.bounds.min.y,
      z: (r.bounds.min.z + r.bounds.max.z) / 2,
    };
    p.state = newMover(pos, this.rng.next() * Math.PI * 2 - Math.PI);
    p.hp = TUNING.combat.maxHp;
    p.dead = false;
    p.cooldown = 0;
    p.history = [{ tick: this.tick, pos }];
    p.events.push({ t: 'respawned' });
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

  /** Web patches and gas clouds. */
  hazards: {
    id: number;
    kind: HazardKind;
    owner: string;
    pos: Vec3;
    radius: number;
    room: number;
    untilTick: number;
    /** Gas: players it already made woozy. */
    hit: Set<string>;
  }[] = [];

  /** Chickens hatched from the chicken gun's eggs. */
  chickens: { id: number; pos: Vec3; yaw: number; room: number; dieTick: number }[] = [];

  /** Rockets, webs and eggs in flight. */
  projectiles: {
    id: number;
    kind: ProjectileKind;
    weapon: WeaponKind;
    owner: string;
    pos: Vec3;
    vel: Vec3;
    dieTick: number;
  }[] = [];

  /** Containers anyone has opened. They stay open, and their contents are on show. */
  readonly opened = new Set<number>();

  /** Items in opened containers in a room, at the spots they are drawn. */
  private openItemsIn(room: number): { id: number; pos: Vec3; furniture: FurnitureInfo }[] {
    const out: { id: number; pos: Vec3; furniture: FurnitureInfo }[] = [];
    for (const fid of this.opened) {
      const f = this.building.furniture[fid]!;
      if (f.room !== room) continue;
      const items = this.containers.get(fid) ?? [];
      items.forEach((it, i) =>
        out.push({ id: it.id, pos: containerItemSpot(f, i, items.length), furniture: f }),
      );
    }
    return out;
  }

  /** E: open or close a door, kick a locked one, open a container, or pick up an item. */
  use(id: string): void {
    const p = this.players.get(id);
    if (!p || p.busy || p.dead) return;
    const room = roomAt(p.state.pos);
    const inside = this.openItemsIn(room);
    const floor = this.floorItems
      .filter((f) => f.room === room)
      .map((f) => ({ id: f.item.id, pos: f.pos }))
      .concat(inside);
    const bags = this.bags.filter((b) => b.room === room);
    const t = findTarget(this.building, p.state, floor, { bags });
    if (!t) return;
    if (t.kind === 'door') {
      const s = this.doors[t.door.id]!;
      if (s.broken) return this.tell(p, 'The door is smashed. It will not close.');
      if (s.locked) {
        if (this.lockpickOf(p)) return this.startPick(p, s.lockLevel, { door: t.door });
        return this.startBusy(p, 'kick', TUNING.items.kickTime, { door: t.door });
      }
      if (s.open && this.someoneInDoorway(t.door)) return;
      this.setDoorOpen(t.door, !s.open);
      if (!s.open) return;
      this.springDoorTraps(t.door);
      return;
    }
    if (t.kind === 'furniture') {
      const f = t.furniture;
      if (f.kind === 'extinguisher') return this.extinguish(p);
      if (this.opened.has(f.id)) {
        const first = (this.containers.get(f.id) ?? [])[0];
        if (!first) return this.tell(p, `The ${FURNITURE[f.kind].name.toLowerCase()} is empty.`);
        return this.takeFromContainer(p, f, first.id);
      }
      const safe = FURNITURE[t.furniture.kind].container === 'safe';
      if (safe) {
        if (!this.lockpickOf(p))
          return this.tell(p, 'The wall safe is locked. You need a lockpick.');
        return this.startPick(p, TUNING.items.safeLockLevel, { furniture: t.furniture });
      }
      return this.openContainer(p, f);
    }
    if (t.kind === 'bag') return this.lootBag(p, t.bagId);
    const inBox = inside.find((x) => x.id === t.itemId);
    if (inBox) return this.takeFromContainer(p, inBox.furniture, inBox.id);
    const i = this.floorItems.findIndex((f) => f.item.id === t.itemId);
    if (i < 0) return;
    if (this.floorItems[i]!.item.kind === 'cookedChicken') {
      this.floorItems.splice(i, 1);
      return this.eat(p);
    }
    if (!this.hasRoom(p, this.floorItems[i]!.item.kind)) return this.tell(p, 'Your bag is full.');
    const [taken] = this.floorItems.splice(i, 1);
    this.receive(p, taken!.item);
  }

  /** F: lock or unlock the door you face with a key. With no key, kick a locked door. */
  useKey(id: string): void {
    const p = this.players.get(id);
    if (!p || p.busy || p.dead) return;
    const key = p.inventory.find((i) => i.kind === 'key');
    const t = findTarget(this.building, p.state, [], { doorsOnly: true });
    if (!key) {
      if (t?.kind === 'door' && this.doors[t.door.id]!.locked && !this.doors[t.door.id]!.broken)
        return this.startBusy(p, 'kick', TUNING.items.kickTime, { door: t.door });
      return this.tell(p, 'You have no key.');
    }
    if (t?.kind !== 'door') return;
    const s = this.doors[t.door.id]!;
    if (s.broken) return this.tell(p, 'The lock is smashed.');
    if (s.open) return this.tell(p, 'Close the door first.');
    s.locked = !s.locked;
    if (s.locked) s.lockLevel = TUNING.items.keyLockLevel;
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
    target: {
      door?: DoorInfo;
      furniture?: FurnitureInfo;
      bagId?: number;
      arm?: Busy['arm'];
      pick?: Busy['pick'];
      spot?: Vec3;
    },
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

  /** Stop what you are doing (picking a lock, searching, arming). */
  cancelBusy(id: string): void {
    const p = this.players.get(id);
    if (p?.busy) {
      p.busy = null;
      this.tell(p, 'Stopped.');
    }
  }

  // ---- Lockpicking ----

  private lockpickOf(p: SimPlayer): Item | undefined {
    return p.inventory.find((i) => i.kind === 'lockpick');
  }

  private startPick(
    p: SimPlayer,
    level: number,
    target: { door?: DoorInfo; furniture?: FurnitureInfo; spot?: Vec3 },
    kind: 'pick' | 'disarm' = 'pick',
  ): void {
    const L = TUNING.lockpick;
    const rings: PickRing[] = [];
    for (let i = 0; i < Math.max(1, level) + L.extraRings; i++) {
      const speed = L.minSpeed + this.rng.next() * (L.maxSpeed - L.minSpeed);
      rings.push({
        phase: (this.rng.next() * 2 - 1) * Math.PI,
        speed: this.rng.chance(0.5) ? speed : -speed,
      });
    }
    this.startBusy(p, kind, L.timeLimit, { ...target, pick: { rings, done: 0, lastT: 0 } });
  }

  /**
   * You pressed to set the current ring, at `t` seconds into picking by your clock.
   * The press counts if the ring's notch was at the pin then. A miss resets every ring.
   */
  pickPress(id: string, t: number): void {
    const p = this.players.get(id);
    const b = p?.busy;
    const pick = b?.pick;
    if (!p || !b || !pick) return;
    const elapsed = (this.tick - b.startTick) / TUNING.net.tickHz;
    if (!(t >= pick.lastT) || t > elapsed + TUNING.lockpick.pressSlack) return;
    pick.lastT = t;
    const ring = pick.rings[pick.done]!;
    const hit = Math.abs(ringAngle(ring, t)) <= TUNING.lockpick.notchWidth / 2;
    if (b.kind === 'disarm') {
      if (hit && ++pick.done < pick.rings.length) return;
      p.busy = null;
      return this.finishDisarm(p, b, hit);
    }
    if (hit) {
      pick.done++;
    } else {
      pick.done = 0;
      return this.tell(p, 'The pick slips. Start again from the first ring.');
    }
    if (pick.done < pick.rings.length) return;
    p.busy = null;
    const lp = this.lockpickOf(p);
    if (lp) {
      lp.uses = (lp.uses ?? 1) - 1;
      if (lp.uses <= 0) {
        p.inventory = p.inventory.filter((i) => i !== lp);
        this.tell(p, 'The lockpick bent out of shape.');
      }
    }
    if (b.door) {
      const s = this.doors[b.door.id]!;
      s.locked = false;
      this.tell(p, 'Click. The lock gives.');
    }
    if (b.furniture) this.openContainer(p, b.furniture);
  }

  // ---- Tick ----

  /** Advances timed actions. Call once per server tick, after applying inputs. */
  step(): void {
    if (this.result) return;
    this.tick++;
    const keep = TUNING.combat.maxRewindSeconds * TUNING.net.tickHz + 2;
    for (const p of this.players.values()) {
      p.history.push({ tick: this.tick, pos: { ...p.state.pos } });
      if (p.history.length > keep) p.history.shift();
      if (p.dead && this.tick >= p.respawnTick) this.respawn(p);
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
      if (b.pick) {
        this.tell(p, b.kind === 'disarm' ? 'You leave it alone.' : 'You give up on the lock.');
        continue;
      }
      if (b.door) this.finishKick(p, b.door);
      if (b.arm) this.finishArm(p, b.arm);
    }
    for (const p of this.players.values()) this.tickEffects(p);
    this.checkSnapTraps();
    this.checkMines();
    this.stepProjectiles();
    this.stepHazards();
    this.stepChickens();
    this.checkWin();
  }

  // ---- Winning ----

  mcguffinCount(p: SimPlayer): number {
    return p.inventory.filter((i) => isMcguffin(i.kind)).length;
  }

  /** Board the helicopter with every mcguffin, or have the most when time runs out. */
  private checkWin(): void {
    const need = TUNING.win.mcguffinsNeeded;
    for (const p of this.players.values()) {
      const onPad = !p.dead && pointInAabb(p.state.pos, this.building.helipad);
      if (onPad && this.mcguffinCount(p) >= need) {
        this.result = { winner: p.id, reason: 'escaped' };
        return;
      }
      if (onPad && !p.onPad)
        this.tell(
          p,
          `The pilot won't leave without all ${need} mcguffins. You have ${this.mcguffinCount(p)}.`,
        );
      p.onPad = onPad;
    }
    if (this.endTick !== null && this.tick >= this.endTick) {
      const ranked = [...this.players.values()].sort(
        (a, b) => this.mcguffinCount(b) - this.mcguffinCount(a),
      );
      const [first, second] = ranked;
      const tie = !first || (second && this.mcguffinCount(second) === this.mcguffinCount(first));
      this.result = { winner: tie ? null : first.id, reason: 'time' };
    }
  }

  private checkSnapTraps(): void {
    for (const p of this.players.values()) {
      const now = new Set<number>();
      if (!p.dead) {
        for (const t of this.traps) {
          if (t.kind !== 'snap' || !t.furniture) continue;
          const r = t.furniture.box;
          const pos = p.state.pos;
          const on =
            pos.x >= r.min.x &&
            pos.x <= r.max.x &&
            pos.z >= r.min.z &&
            pos.z <= r.max.z &&
            Math.abs(pos.y - r.min.y) < 0.1;
          if (on) now.add(t.id);
        }
      }
      for (const id of now) {
        if (p.onTraps.has(id)) continue;
        const t = this.traps.find((x) => x.id === id);
        if (t) this.springSnap(t, p);
      }
      p.onTraps = now;
    }
  }

  private springSnap(t: PlacedTrap, victim: SimPlayer): void {
    this.traps = this.traps.filter((x) => x !== t);
    const def = TRAPS.snap;
    victim.snaredUntil = this.tick + def.effect.seconds * TUNING.net.tickHz;
    this.tell(victim, 'SNAP! A trap under the rug has you by the leg.');
    const owner = this.players.get(t.owner) ?? null;
    if (owner && owner !== victim) this.tell(owner, 'Your snap trap caught someone.');
    this.noise(victim, 'snap', roomAt(victim.state.pos), 0);
    this.damage(victim, def.damage, owner === victim ? null : owner);
  }

  /** A door gun on this door fires from its mount through the doorway. */
  private springDoorTraps(d: DoorInfo): void {
    for (const t of this.traps.filter((x) => x.door?.id === d.id)) {
      this.traps = this.traps.filter((x) => x !== t);
      if (t.kind !== 'doorGun' || !t.mount) continue;
      const m = t.mount.box;
      const floorY = this.building.rooms[t.mount.room]!.bounds.min.y;
      const y = floorY + TUNING.traps.gunHeight;
      const start = { x: (m.min.x + m.max.x) / 2, y, z: (m.min.z + m.max.z) / 2 };
      const target = { x: (d.box.min.x + d.box.max.x) / 2, z: (d.box.min.z + d.box.max.z) / 2 };
      const len = Math.hypot(target.x - start.x, target.z - start.z) || 1;
      const dir = { x: (target.x - start.x) / len, z: (target.z - start.z) / len };
      // Begin just outside the mount so the ray doesn't hit the furniture it sits on.
      const exit = exitDistance(start, dir, m) + 0.05;
      const origin = { x: start.x + dir.x * exit, y, z: start.z + dir.z * exit };
      const w = WEAPONS[TRAPS.doorGun.fires];
      const wall = this.collision.raycast(origin, { x: dir.x, y: 0, z: dir.z }, w.range);
      let end = wall ? wall.distance : w.range;
      let victim: SimPlayer | null = null;
      for (const q of this.players.values()) {
        if (q.dead) continue;
        const hit = rayHitsCylinder(origin, dir.x, dir.z, q.state.pos);
        if (hit !== null && hit < end) {
          end = hit;
          victim = q;
        }
      }
      const to = { x: origin.x + dir.x * end, y, z: origin.z + dir.z * end };
      const roomOfMount = t.mount.room;
      for (const q of this.players.values()) {
        if (this.roomsSeenFrom(roomAt(q.state.pos)).has(roomOfMount)) {
          q.events.push({ t: 'shot', by: t.owner, weapon: TRAPS.doorGun.fires, from: origin, to });
        }
      }
      for (const q of this.players.values()) {
        if (this.roomDistance(roomOfMount, roomAt(q.state.pos)) <= w.noiseRooms) {
          q.events.push({ t: 'sound', sound: 'gunshot', room: roomOfMount });
        }
      }
      const owner = this.players.get(t.owner) ?? null;
      if (owner) this.tell(owner, 'Your door gun went off.');
      if (victim) {
        this.tell(victim, 'BANG! A gun rigged to the door fired as it opened.');
        this.damage(victim, w.damage, owner === victim ? null : owner);
      }
    }
  }

  // ---- Crafting and placing traps ----

  craft(id: string, recipeId: string): void {
    const p = this.players.get(id);
    const r = RECIPES.find((x) => x.id === recipeId);
    if (!p || p.dead || !r) return;
    if (missingFor(r, p.inventory).length)
      return this.tell(p, `Missing parts for the ${r.name.toLowerCase()}.`);
    for (const n of r.needs) {
      for (let i = 0; i < n.count; i++) {
        const idx = p.inventory.findIndex((x) => x.kind === n.kind);
        const [gone] = p.inventory.splice(idx, 1);
        if (gone && gone.id === p.equipped) p.equipped = null;
      }
    }
    p.inventory.push(makeItem(this.nextItemId++, r.makes));
    this.tell(p, `Crafted: ${ITEMS[r.makes].name}.`);
  }

  /**
   * T with a trap item. Snap trap: aim at a rug. Door gun: first aim at a closed
   * door, then at furniture in the room to mount the gun. Then hold still to arm.
   */
  placeTrap(id: string, itemId: number): void {
    const p = this.players.get(id);
    if (!p || p.dead || p.busy) return;
    const item = p.inventory.find((i) => i.id === itemId);
    const kind = item && trapOfItem(item.kind);
    if (!item || !kind) return;
    const def = TRAPS[kind];
    const taken = (pred: (t: PlacedTrap) => boolean) => this.traps.some(pred);
    if (kind === 'snap') {
      const rug = findFurniture(this.building, p.state, def.anchors);
      if (!rug) return this.tell(p, 'Aim at a rug to hide the snap trap under it.');
      if (taken((t) => t.furniture?.id === rug.id))
        return this.tell(p, 'There is already a trap here.');
      return this.startArm(p, { itemId, kind, door: null, furniture: rug, mount: null, pos: null });
    }
    if (kind === 'propane') {
      const t = findTarget(this.building, p.state, []);
      const anchors: readonly string[] = def.anchors;
      const f = t?.kind === 'furniture' && anchors.includes(t.furniture.kind) ? t.furniture : null;
      if (!f)
        return this.tell(p, 'Aim at a closed drawer, TV or wall safe to hide the propane in it.');
      if (this.opened.has(f.id)) return this.tell(p, 'That is already open. Pick a closed one.');
      if (taken((x) => x.furniture?.id === f.id))
        return this.tell(p, 'There is already a trap here.');
      return this.startArm(p, { itemId, kind, door: null, furniture: f, mount: null, pos: null });
    }
    if (kind === 'proxMine') {
      return this.startArm(p, {
        itemId,
        kind,
        door: null,
        furniture: null,
        mount: null,
        pos: { ...p.state.pos },
      });
    }
    if (!p.placing || p.placing.itemId !== itemId) {
      const t = findTarget(this.building, p.state, [], { doorsOnly: true });
      if (t?.kind !== 'door') return this.tell(p, 'Aim at a closed door to rig the gun to it.');
      const s = this.doors[t.door.id]!;
      if (s.open || s.broken) return this.tell(p, 'The door must be closed.');
      if (taken((x) => x.door?.id === t.door.id))
        return this.tell(p, 'This door is already rigged.');
      p.placing = { itemId, door: t.door };
      return this.tell(
        p,
        'String tied to the door. Now aim at furniture in this room to mount the gun, and press T.',
      );
    }
    const door = p.placing.door;
    const room = roomAt(p.state.pos);
    if (door.a !== room && door.b !== room) {
      p.placing = null;
      return this.tell(p, 'You walked away from the door. Start again.');
    }
    const mount = findFurniture(this.building, p.state, 'any');
    if (!mount || mount.kind === 'rug')
      return this.tell(p, 'Aim at a piece of furniture to mount the gun on.');
    this.startArm(p, { itemId, kind, door, furniture: null, mount, pos: null });
  }

  cancelPlacement(id: string): void {
    const p = this.players.get(id);
    if (p) p.placing = null;
  }

  private startArm(p: SimPlayer, arm: NonNullable<Busy['arm']>): void {
    this.startBusy(p, 'arm', TUNING.traps.armTime, { arm });
    this.noise(p, 'arming', roomAt(p.state.pos), TUNING.traps.armingNoiseRooms);
  }

  private finishArm(p: SimPlayer, arm: NonNullable<Busy['arm']>): void {
    const idx = p.inventory.findIndex((i) => i.id === arm.itemId);
    if (idx < 0) return;
    if (arm.door) {
      const s = this.doors[arm.door.id]!;
      if (s.open || s.broken) return this.tell(p, 'The door was opened. The trap was not set.');
    }
    p.inventory.splice(idx, 1);
    p.placing = null;
    this.traps.push({
      id: this.nextItemId++,
      kind: arm.kind,
      owner: p.id,
      door: arm.door,
      furniture: arm.furniture,
      mount: arm.mount,
      pos: arm.pos,
      fuseTick: null,
      // Whoever is standing on a new mine doesn't set it off until they come back.
      near: new Set(arm.pos ? this.playersNear(arm.pos).map((q) => q.id) : []),
    });
    // You start on the rug you just trapped; it only goes off when someone steps onto it.
    if (arm.furniture) {
      const last = this.traps[this.traps.length - 1]!;
      for (const q of this.players.values()) {
        const pos = q.state.pos;
        const r = arm.furniture.box;
        if (pos.x >= r.min.x && pos.x <= r.max.x && pos.z >= r.min.z && pos.z <= r.max.z)
          q.onTraps.add(last.id);
      }
    }
    this.tell(p, `${TRAPS[arm.kind].name} armed.`);
  }

  /** G: reveals every trap in your room for a few seconds. */
  useScanner(id: string): void {
    const p = this.players.get(id);
    if (!p || p.dead) return;
    const sc = p.inventory.find((i) => i.kind === 'scanner');
    if (!sc) return this.tell(p, 'You have no scanner.');
    sc.uses = (sc.uses ?? 1) - 1;
    if (sc.uses <= 0) p.inventory = p.inventory.filter((i) => i !== sc);
    const room = roomAt(p.state.pos);
    const found = this.traps.filter((t) => this.trapRooms(t).includes(room));
    const until = this.tick + TUNING.traps.scanSeconds * TUNING.net.tickHz;
    for (const t of found) p.revealed.set(t.id, until);
    const left =
      sc.uses > 0 ? ` (${sc.uses} charge${sc.uses === 1 ? '' : 's'} left)` : ' (scanner used up)';
    this.tell(
      p,
      `Scanner: ${found.length ? `${found.length} trap${found.length === 1 ? '' : 's'} here!` : 'no traps here.'}${left}`,
    );
  }

  /**
   * R with snippers: try to disarm a trap on the door you face, or under the rug you
   * look at or stand on. You never know if anything is there until you finish:
   * every ring set clears it, one miss sets it off.
   */
  disarm(id: string): void {
    const p = this.players.get(id);
    if (!p || p.dead || p.busy) return;
    if (!p.inventory.some((i) => i.kind === 'snippers'))
      return this.tell(p, 'You have no snippers.');
    const lookingDown = p.state.pitch <= -TUNING.player.lookDownPitch;
    const rug = findFurniture(this.building, p.state, TRAPS.snap.anchors);
    const level = TUNING.traps.disarmLevel;
    if (lookingDown) {
      if (rug) return this.startPick(p, level, { furniture: rug }, 'disarm');
      const spot = lookSpot(p.state);
      if (spot)
        return this.startPick(
          p,
          level,
          { spot: { x: spot.x, y: p.state.pos.y, z: spot.z } },
          'disarm',
        );
    }
    const t = findTarget(this.building, p.state, []);
    if (t?.kind === 'door') return this.startPick(p, level, { door: t.door }, 'disarm');
    if (t?.kind === 'furniture' && FURNITURE[t.furniture.kind].container)
      return this.startPick(p, level, { furniture: t.furniture }, 'disarm');
    if (rug) return this.startPick(p, level, { furniture: rug }, 'disarm');
    this.tell(p, 'Aim at a door, a rug, a closed container, or look down at the floor.');
  }

  private finishDisarm(p: SimPlayer, b: Busy, success: boolean): void {
    const sn = p.inventory.find((i) => i.kind === 'snippers');
    if (sn) {
      sn.uses = (sn.uses ?? 1) - 1;
      if (sn.uses <= 0) p.inventory = p.inventory.filter((i) => i !== sn);
    }
    const spot = b.spot;
    const trap = this.traps.find((x) =>
      b.door
        ? x.door?.id === b.door.id
        : spot
          ? !!x.pos &&
            Math.hypot(x.pos.x - spot.x, x.pos.z - spot.z) <= TUNING.traps.mineDisarmReach &&
            Math.abs(x.pos.y - spot.y) < 1
          : x.furniture?.id === b.furniture?.id,
    );
    if (!trap) {
      return this.tell(
        p,
        success
          ? 'You check it carefully. There was no trap.'
          : 'The snippers slip. Nothing happens.',
      );
    }
    if (!success) {
      this.tell(p, 'Wrong wire!');
      if (b.door) return this.springDoorTraps(b.door);
      if (trap.kind === 'snap') return this.springSnap(trap, p);
      return this.explode(trap, trap.pos ?? centreOf(trap.furniture!.box));
    }
    this.traps = this.traps.filter((x) => x !== trap);
    const name = TRAPS[trap.kind].name.toLowerCase();
    if (this.bagCount(p) < TUNING.items.bagSize) {
      p.inventory.push(makeItem(this.nextItemId++, TRAPS[trap.kind].item));
      this.tell(p, `Disarmed a ${name}. It's yours now.`);
    } else {
      this.tell(p, `Disarmed a ${name}. Your bag is full, so you leave it in pieces.`);
    }
  }

  private playersNear(at: Vec3): SimPlayer[] {
    const r = TUNING.traps.mineTriggerRadius;
    return [...this.players.values()].filter(
      (q) =>
        !q.dead &&
        Math.abs(q.state.pos.y - at.y) < 1 &&
        Math.hypot(q.state.pos.x - at.x, q.state.pos.z - at.z) <= r,
    );
  }

  /** Mines start beeping when someone new comes close, and go off after a short fuse. */
  private checkMines(): void {
    for (const t of [...this.traps]) {
      if (t.kind !== 'proxMine' || !t.pos) continue;
      if (t.fuseTick !== null) {
        if (this.tick >= t.fuseTick) this.explode(t, t.pos);
        continue;
      }
      const now = new Set(this.playersNear(t.pos).map((q) => q.id));
      const fresh = [...now].some((id) => !t.near.has(id));
      t.near = now;
      if (!fresh) continue;
      t.fuseTick = this.tick + Math.round(TUNING.traps.mineFuseSeconds * TUNING.net.tickHz);
      const room = roomAt(t.pos);
      for (const q of this.players.values()) {
        if (this.roomDistance(room, roomAt(q.state.pos)) <= 1)
          q.events.push({ t: 'sound', sound: 'beep', room });
      }
    }
  }

  /** A trap blows up: damage falling off with distance, plus its effect, for everyone in its room in range. */
  private explode(t: PlacedTrap, at: Vec3): void {
    this.traps = this.traps.filter((x) => x !== t);
    const def: TrapDef = TRAPS[t.kind];
    const blast = def.blast;
    if (!blast) return;
    const owner = this.players.get(t.owner) ?? null;
    if (owner) this.tell(owner, `Your ${def.name.toLowerCase()} went off.`);
    const effect = def.effect;
    this.blast(at, t.furniture ? t.furniture.room : roomAt(at), {
      radius: blast.radius,
      damage: def.damage,
      effect:
        effect && effect.kind !== 'snared'
          ? { effect: effect.kind, seconds: effect.seconds }
          : null,
      owner: t.owner,
      kind: t.kind === 'propane' ? 'propane' : 'mine',
    });
  }

  /** Area damage falling off from the centre to a third at the edge, for everyone in the room in range. */
  private blast(
    at: Vec3,
    room: number,
    o: {
      radius: number;
      damage: number;
      effect: { effect: EffectKind; seconds: number } | null;
      owner: string;
      kind: ExplosionKind;
    },
  ): void {
    const owner = this.players.get(o.owner) ?? null;
    for (const q of this.players.values()) {
      if (this.roomsSeenFrom(roomAt(q.state.pos)).has(room))
        q.events.push({ t: 'explosion', pos: at, radius: o.radius, kind: o.kind });
      if (this.roomDistance(room, roomAt(q.state.pos)) <= TUNING.traps.blastNoiseRooms)
        q.events.push({ t: 'sound', sound: 'explosion', room });
    }
    for (const q of this.players.values()) {
      if (q.dead || roomAt(q.state.pos) !== room) continue;
      const mid = { ...q.state.pos, y: q.state.pos.y + TUNING.player.height / 2 };
      const d = Math.hypot(mid.x - at.x, Math.max(0, Math.abs(mid.y - at.y) - 0.9), mid.z - at.z);
      if (d > o.radius) continue;
      this.damage(q, o.damage * (1 - (2 / 3) * (d / o.radius)), owner === q ? null : owner);
      if (!q.dead && o.effect) this.applyEffect(q.id, o.effect.effect, o.owner, o.effect.seconds);
    }
  }

  private trapRooms(t: PlacedTrap): number[] {
    if (t.pos) return [roomAt(t.pos)];
    if (t.door) return [t.door.a, t.door.b];
    return t.furniture ? [t.furniture.room] : t.mount ? [t.mount.room] : [];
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
      this.springDoorTraps(d);
    } else {
      this.tell(p, 'The door holds. Kick again.');
      this.broadcastSound('kick', room, p);
    }
  }

  /** Opens a container for good; what is inside is on show to anyone in view. */
  private openContainer(p: SimPlayer, f: FurnitureInfo): void {
    this.opened.add(f.id);
    const rigged = this.traps.find((x) => x.kind === 'propane' && x.furniture?.id === f.id);
    if (rigged) {
      this.tell(p, 'A hiss of gas, then a fireball!');
      this.explode(rigged, centreOf(f.box));
    }
    const items = this.containers.get(f.id) ?? [];
    const name = FURNITURE[f.kind].name.toLowerCase();
    this.tell(
      p,
      items.length
        ? `In the ${name}: ${items.map((i) => ITEMS[i.kind].name).join(', ')}. [E] to take.`
        : `The ${name} is empty.`,
    );
  }

  /** Items that take up bag room: everything but mcguffins, which always fit. */
  private bagCount(p: SimPlayer): number {
    return p.inventory.filter((i) => !isMcguffin(i.kind)).length;
  }

  private hasRoom(p: SimPlayer, kind: ItemKind): boolean {
    return isMcguffin(kind) || this.bagCount(p) < TUNING.items.bagSize;
  }

  private takeFromContainer(p: SimPlayer, f: FurnitureInfo, itemId: number): void {
    const items = this.containers.get(f.id) ?? [];
    const i = items.findIndex((x) => x.id === itemId);
    if (i < 0) return;
    if (!this.hasRoom(p, items[i]!.kind)) return this.tell(p, 'Your bag is full.');
    const [taken] = items.splice(i, 1);
    this.receive(p, taken!);
  }

  /**
   * Puts a picked-up item in your bag. You carry one of each gun (revolvers
   * excepted: they are trap parts); a second one just tops up your rounds.
   */
  private receive(p: SimPlayer, item: Item, quiet = false): void {
    const w = weaponOfItem(item.kind);
    const def: WeaponDef | null = w ? WEAPONS[w] : null;
    const have = def && !def.stacks ? p.inventory.find((i) => i.kind === item.kind) : undefined;
    if (have) {
      const extra = item.uses ?? 0;
      have.uses = (have.uses ?? 0) + extra;
      if (!quiet)
        this.tell(p, `You already have a ${def!.name.toLowerCase()}. Took its ${extra} rounds.`);
      return;
    }
    p.inventory.push(item);
    if (!quiet) this.tell(p, `Picked up: ${ITEMS[item.kind].name}.`);
  }

  private lootBag(p: SimPlayer, bagId: number): void {
    const bag = this.bags.find((b) => b.id === bagId);
    if (!bag) return;
    // Mcguffins always fit; the rest fill what room is left.
    let room = TUNING.items.bagSize - this.bagCount(p);
    const taken: Item[] = [];
    for (const it of bag.items) {
      if (isMcguffin(it.kind)) taken.push(it);
      else if (room > 0) {
        taken.push(it);
        room--;
      }
    }
    bag.items = bag.items.filter((it) => !taken.includes(it));
    for (const it of taken) this.receive(p, it, true);
    if (!bag.items.length) this.bags = this.bags.filter((b) => b !== bag);
    this.tell(
      p,
      taken.length
        ? `Looted: ${taken.map((i) => ITEMS[i.kind].name).join(', ')}.`
        : 'The bag is empty.',
    );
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
      others.push({
        id: q.id,
        avatar: q.avatar,
        pos: q.state.pos,
        yaw: q.state.yaw,
        dead: q.dead,
        weapon: this.heldWeapon(q),
        effects: this.effectTimes(q),
      });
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
          ...(p.busy.pick
            ? {
                pick: {
                  rings: p.busy.pick.rings,
                  done: p.busy.pick.done,
                  elapsed: (this.tick - p.busy.startTick) / TUNING.net.tickHz,
                },
              }
            : {}),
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
      me: {
        hp: p.hp,
        dead: p.dead,
        respawnIn: p.dead ? Math.max(0, (p.respawnTick - this.tick) / TUNING.net.tickHz) : 0,
        equipped: p.equipped,
        snared: Math.max(0, (p.snaredUntil - this.tick) / TUNING.net.tickHz),
        effects: this.effectTimes(p),
        placing: p.placing ? { itemId: p.placing.itemId, door: p.placing.door.id } : null,
      },
      traps: this.traps
        .filter((t) => t.owner === p.id || (p.revealed.get(t.id) ?? 0) > this.tick)
        .filter((t) => this.trapRooms(t).some((r) => seen.has(r)))
        .map((t): TrapState => ({
          id: t.id,
          kind: t.kind,
          door: t.door?.id ?? null,
          furniture: t.furniture?.id ?? null,
          mount: t.mount?.id ?? null,
          pos: t.pos,
          mine: t.owner === p.id,
        })),
      bags: this.bags
        .filter((b) => seen.has(b.room))
        .map((b): BagState => ({ id: b.id, pos: b.pos })),
      openContainers: [...this.opened]
        .filter((fid) => seen.has(this.building.furniture[fid]!.room))
        .map((fid) => ({
          furnitureId: fid,
          items: (this.containers.get(fid) ?? []).map((i) => ({ id: i.id, kind: i.kind })),
        })),
      mcguffins: this.mcguffinsFor(p),
      projectiles: this.projectiles
        .filter((x) => seen.has(roomAt(x.pos)))
        .map((x) => ({ id: x.id, kind: x.kind, pos: x.pos, vel: x.vel })),
      hazards: this.hazards
        .filter((h) => seen.has(h.room))
        .map((h) => ({ id: h.id, kind: h.kind, pos: h.pos, radius: h.radius })),
      chickens: this.chickens
        .filter((c) => seen.has(c.room))
        .map((c) => ({ id: c.id, pos: c.pos, yaw: c.yaw })),
      timeLeft:
        this.endTick === null ? null : Math.max(0, (this.endTick - this.tick) / TUNING.net.tickHz),
    };
  }

  /** Where each mcguffin is: carried, on a floor, in a container or in a dead spy's bag. */
  private mcguffinsFor(p: SimPlayer): McguffinState[] {
    return MCGUFFINS.map((kind): McguffinState => {
      for (const q of this.players.values()) {
        if (q.inventory.some((i) => i.kind === kind))
          return { kind, room: null, holder: q === p ? 'you' : 'opponent' };
      }
      const f = this.floorItems.find((x) => x.item.kind === kind);
      if (f) return { kind, room: f.room, holder: null };
      for (const [fid, items] of this.containers) {
        if (items.some((i) => i.kind === kind))
          return { kind, room: this.building.furniture[fid]!.room, holder: null };
      }
      const bag = this.bags.find((b) => b.items.some((i) => i.kind === kind));
      return { kind, room: bag ? bag.room : null, holder: null };
    });
  }

  /** Moves a player (tests only). */
  teleport(id: string, pos: Vec3): void {
    const p = this.players.get(id);
    if (!p) return;
    p.state = { ...p.state, pos: { ...pos }, vy: 0 };
    p.history = [{ tick: this.tick, pos: { ...pos } }];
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

/** Distance along a horizontal ray from a point inside a box to where it leaves the box. */
function exitDistance(
  p: Vec3,
  dir: { x: number; z: number },
  box: { min: Vec3; max: Vec3 },
): number {
  let t = Infinity;
  if (dir.x > 1e-9) t = Math.min(t, (box.max.x - p.x) / dir.x);
  if (dir.x < -1e-9) t = Math.min(t, (box.min.x - p.x) / dir.x);
  if (dir.z > 1e-9) t = Math.min(t, (box.max.z - p.z) / dir.z);
  if (dir.z < -1e-9) t = Math.min(t, (box.min.z - p.z) / dir.z);
  return Number.isFinite(t) ? Math.max(0, t) : 0;
}
