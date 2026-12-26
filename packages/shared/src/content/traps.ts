import type { EffectKind } from './effects.ts';
import type { ItemKind } from './items.ts';

/**
 * Four kinds of trap (Matt, 2026-12-26), each upgraded from level 1 to 3 with
 * a "trap upgrade" gizmo. T puts a trap in its own kind of spot in your room:
 *
 * - bear trap: under a rug, snaps on whoever steps on it;
 * - propane: in a drawer, cabinet or safe, a fireball when it is opened;
 * - anvil: over a door, drops on whoever opens it;
 * - proximity mine: thrown at the wall you face, blows up when someone comes close.
 *
 * Level 1 is easy to spot (a blinking light) and does little damage; level 2
 * is harder to spot and does a lot; level 3 is hidden and kills. Higher levels
 * take longer to set.
 */
export type TrapKind = 'bearTrap' | 'propaneTrap' | 'anvilTrap' | 'proxMine';
export type TrapLevel = 1 | 2 | 3;
export const MAX_TRAP_LEVEL: TrapLevel = 3;

/** Where a kind of trap goes. */
export type TrapSpot = 'rug' | 'container' | 'door' | 'wall';

/** A value per level: [level 1, level 2, level 3]. */
type PerLevel = readonly [number, number, number];

export interface TrapDef {
  name: string;
  spot: TrapSpot;
  /** Damage to whoever sets it off. */
  damage: PerLevel;
  /** Status effect on whoever sets it off (and on anyone a blast reaches). */
  effect?: { kind: 'snared' | EffectKind; seconds: PerLevel };
  /** Blows up: everyone near takes damage too, less with distance. Radius in metres. */
  blast?: PerLevel;
  /** What the victim reads. */
  cry: string;
  /** Short note for the bag. */
  does: string;
}

export const TRAPS = {
  bearTrap: {
    name: 'Bear trap',
    spot: 'rug',
    damage: [30, 70, 150],
    effect: { kind: 'snared', seconds: [2, 3, 4] },
    cry: 'SNAP!',
    does: 'under a rug: grabs the leg',
  },
  propaneTrap: {
    name: 'Propane trap',
    spot: 'container',
    damage: [30, 70, 150],
    blast: [2, 2.5, 3],
    effect: { kind: 'burning', seconds: [4, 6, 8] },
    cry: 'Hiss... fireball!',
    does: 'in a drawer or safe: fireball',
  },
  anvilTrap: {
    name: 'Anvil trap',
    spot: 'door',
    damage: [30, 70, 150],
    effect: { kind: 'stunned', seconds: [1.5, 2.5, 3.5] },
    cry: 'CLANG!',
    does: 'over a door: drops on whoever opens it',
  },
  proxMine: {
    name: 'Proximity mine',
    spot: 'wall',
    damage: [30, 70, 150],
    blast: [2.5, 3, 3.5],
    effect: { kind: 'burning', seconds: [4, 6, 8] },
    cry: 'BOOM!',
    does: 'thrown onto a wall: blows up when someone comes close',
  },
} as const satisfies Record<TrapKind, TrapDef>;

/** How each level behaves. */
export const TRAP_LEVELS = {
  names: ['Level 1', 'Level 2', 'Level 3'],
  /** Seconds holding still to set one. */
  armSeconds: [1, 2, 3.5] as PerLevel,
  /**
   * How close another spy must be to spot it: level 1 blinks, so anyone who
   * can see into its room spots it; level 2 only up close; level 3 never
   * (only a scanner shows it).
   */
  spotRange: [Infinity, 3, 0] as PerLevel,
} as const;

export function isTrapKind(kind: ItemKind | string): kind is TrapKind {
  return Object.hasOwn(TRAPS, kind);
}

/** A trap item's level (missing means 1). */
export function trapLevel(item: { level?: number }): TrapLevel {
  const l = item.level ?? 1;
  return (l >= 3 ? 3 : l <= 1 ? 1 : 2) as TrapLevel;
}

/** "Bear trap (level 2)". */
export function trapLabel(kind: TrapKind, level: TrapLevel): string {
  return `${TRAPS[kind].name} (level ${level})`;
}

export function trapDamage(kind: TrapKind, level: TrapLevel): number {
  return TRAPS[kind].damage[level - 1]!;
}

export function trapBlast(kind: TrapKind, level: TrapLevel): number {
  const d: TrapDef = TRAPS[kind];
  return d.blast ? d.blast[level - 1]! : 0;
}

export function trapEffect(
  kind: TrapKind,
  level: TrapLevel,
): { kind: 'snared' | EffectKind; seconds: number } | null {
  const d: TrapDef = TRAPS[kind];
  return d.effect ? { kind: d.effect.kind, seconds: d.effect.seconds[level - 1]! } : null;
}
