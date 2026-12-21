import type { EffectKind } from './effects.ts';
import type { ItemKind } from './items.ts';

/** How a weapon delivers damage. Projectiles fly and explode (the RPG). */
export type FireMode = 'melee' | 'hitscan' | 'projectile';

export interface WeaponDef {
  name: string;
  mode: FireMode;
  /** Damage per hit (per pellet for shotguns). */
  damage: number;
  /** Seconds between attacks. */
  cooldown: number;
  /** Metres. For melee, how far the swing reaches from your centre. */
  range: number;
  /** Rays per shot. */
  pellets: number;
  /** Random yaw spread per ray, radians (half-width). */
  spread: number;
  /** Full damage up to this distance, then linear falloff to `falloffMin` of it at `range`. */
  falloffStart: number;
  falloffMin: number;
  /** Melee only: cosine of the widest angle off your facing that still connects. */
  arc: number;
  /** Heard by players within this many rooms (0: same room only). */
  noiseRooms: number;
  /** Placeholder view-model colour. */
  color: number;
  /** A status effect on whoever it hits. */
  onHit?: { effect: EffectKind; seconds: number };
  /**
   * Projectile weapons: what flies, its speed (m/s) and lifetime, and the blast
   * where it lands (0 for none).
   */
  projectile?: {
    kind: 'rocket' | 'web' | 'egg';
    speed: number;
    blastRadius: number;
    lifeSeconds: number;
  };
  /** Leaves a cloud where the shot ends (the fart gun). */
  cloud?: true;
  /** You can carry more than one (revolvers are trap parts). */
  stacks?: true;
}

const melee = {
  mode: 'melee',
  pellets: 1,
  spread: 0,
  falloffStart: 99,
  falloffMin: 1,
  noiseRooms: 0,
} as const;
const gun = { mode: 'hitscan', arc: 0 } as const;

export const WEAPONS = {
  fists: {
    ...melee,
    name: 'Fists',
    damage: 8,
    cooldown: 0.35,
    range: 1.6,
    arc: 0.7,
    color: 0xd8b48a,
  },
  pipe: {
    ...melee,
    name: 'Lead pipe',
    damage: 20,
    cooldown: 0.6,
    range: 1.9,
    arc: 0.7,
    color: 0x8a8f96,
  },
  handgun: {
    ...gun,
    name: 'Handgun',
    damage: 12,
    cooldown: 0.25,
    range: 40,
    pellets: 1,
    spread: 0.015,
    falloffStart: 40,
    falloffMin: 1,
    noiseRooms: 2,
    color: 0x30333a,
  },
  revolver: {
    ...gun,
    name: 'Revolver',
    damage: 35,
    cooldown: 0.8,
    range: 40,
    pellets: 1,
    spread: 0.008,
    falloffStart: 40,
    falloffMin: 1,
    noiseRooms: 2,
    color: 0x5a4a3a,
    stacks: true,
  },
  shotgun: {
    ...gun,
    name: 'Shotgun',
    damage: 8,
    cooldown: 0.9,
    range: 15,
    pellets: 9,
    spread: 0.09,
    falloffStart: 4,
    falloffMin: 0.2,
    noiseRooms: 2,
    color: 0x6b3a1e,
  },
  smg: {
    ...gun,
    name: 'Submachine gun',
    damage: 7,
    cooldown: 0.09,
    range: 30,
    pellets: 1,
    spread: 0.04,
    falloffStart: 12,
    falloffMin: 0.5,
    noiseRooms: 2,
    color: 0x26282c,
  },
  taser: {
    ...gun,
    name: 'Taser',
    damage: 4,
    cooldown: 1.5,
    range: 7,
    pellets: 1,
    spread: 0.01,
    falloffStart: 7,
    falloffMin: 1,
    noiseRooms: 0,
    color: 0xe0c020,
    onHit: { effect: 'stunned', seconds: 3 },
  },
  laser: {
    ...gun,
    name: 'Laser gun',
    damage: 10,
    cooldown: 0.5,
    range: 40,
    pellets: 1,
    spread: 0,
    falloffStart: 40,
    falloffMin: 1,
    noiseRooms: 1,
    color: 0xd02060,
    onHit: { effect: 'burning', seconds: 4 },
  },
  flamethrower: {
    ...gun,
    name: 'Flamethrower',
    damage: 2,
    cooldown: 0.12,
    range: 5,
    pellets: 4,
    spread: 0.25,
    falloffStart: 5,
    falloffMin: 1,
    noiseRooms: 1,
    color: 0x9a3a10,
    onHit: { effect: 'burning', seconds: 4 },
  },
  blowgun: {
    ...gun,
    name: 'Poison blowgun',
    damage: 4,
    cooldown: 1.2,
    range: 25,
    pellets: 1,
    spread: 0.01,
    falloffStart: 25,
    falloffMin: 1,
    noiseRooms: 0,
    color: 0x6a8a3a,
    onHit: { effect: 'poisoned', seconds: 600 },
  },
  rpg: {
    name: 'RPG',
    mode: 'projectile',
    arc: 0,
    damage: 60,
    cooldown: 1.5,
    range: 60,
    pellets: 1,
    spread: 0,
    falloffStart: 60,
    falloffMin: 1,
    noiseRooms: 3,
    color: 0x4a5a2a,
    onHit: { effect: 'burning', seconds: 3 },
    projectile: { kind: 'rocket', speed: 18, blastRadius: 3.5, lifeSeconds: 3 },
  },
  webShooter: {
    name: 'Web shooter',
    mode: 'projectile',
    arc: 0,
    damage: 0,
    cooldown: 1.0,
    range: 30,
    pellets: 1,
    spread: 0,
    falloffStart: 30,
    falloffMin: 1,
    noiseRooms: 0,
    color: 0xe8e8f0,
    onHit: { effect: 'webbed', seconds: 10 },
    projectile: { kind: 'web', speed: 22, blastRadius: 0, lifeSeconds: 1.5 },
  },
  fartGun: {
    ...gun,
    name: 'Fart gun',
    damage: 0,
    cooldown: 1.2,
    range: 5,
    pellets: 1,
    spread: 0,
    falloffStart: 5,
    falloffMin: 1,
    noiseRooms: 1,
    color: 0x8aa040,
    onHit: { effect: 'woozy', seconds: 8 },
    cloud: true,
  },
  chickenGun: {
    name: 'Chicken gun',
    mode: 'projectile',
    arc: 0,
    damage: 0,
    cooldown: 1.0,
    range: 30,
    pellets: 1,
    spread: 0,
    falloffStart: 30,
    falloffMin: 1,
    noiseRooms: 1,
    color: 0xf0e0b0,
    projectile: { kind: 'egg', speed: 14, blastRadius: 0, lifeSeconds: 2 },
  },
} as const satisfies Record<string, WeaponDef>;

export type WeaponKind = keyof typeof WEAPONS;

export function isWeaponKind(v: unknown): v is WeaponKind {
  return typeof v === 'string' && Object.hasOwn(WEAPONS, v);
}

/** Weapons that are inventory items (everything except fists). */
export function weaponOfItem(kind: ItemKind): WeaponKind | null {
  return isWeaponKind(kind) ? kind : null;
}

/** Damage at a distance, after falloff. */
export function damageAt(w: WeaponDef, distance: number): number {
  if (distance <= w.falloffStart) return w.damage;
  const t = Math.min(1, (distance - w.falloffStart) / Math.max(1e-6, w.range - w.falloffStart));
  return w.damage * (1 - t * (1 - w.falloffMin));
}
