import type { ItemKind } from './items.ts';

/** How a weapon delivers damage. 'projectile' is reserved for later weapons (RPG, darts, drone). */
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
