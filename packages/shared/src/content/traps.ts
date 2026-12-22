import type { EffectKind } from './effects.ts';
import type { ItemKind } from './items.ts';

/**
 * Traps are built from parts. Any dangerous part can be placed on its own as a
 * simple trap; any two or three parts (at least one dangerous) craft a stronger
 * one. Damage depends only on how many parts went in; each part adds its own
 * effect on top.
 */

/** What a trap looks and sounds like: picked from its strongest part. */
export type TrapKind = 'doorGun' | 'snap' | 'propane' | 'proxMine';

/** What sets a trap off: where it was placed decides. */
export type TrapTrigger = 'doorOpened' | 'steppedOn' | 'containerOpened' | 'proximity';

export interface TrapPartDef {
  /** Can be placed on its own as a simple trap. */
  dangerous: boolean;
  /** Status effect on whoever sets it off. */
  effect?: { kind: 'snared' | EffectKind; seconds: number };
  /** Blows up: everyone near takes damage too, not only whoever set it off. */
  blast?: number;
  /** Look, when this is the strongest part. */
  style: TrapKind;
  /** What it adds, for the bag. */
  adds: string;
}

export const TRAP_PARTS = {
  explosive: {
    dangerous: true,
    blast: 3,
    effect: { kind: 'burning', seconds: 6 },
    style: 'proxMine',
    adds: 'blows up, sets on fire',
  },
  propaneTank: {
    dangerous: true,
    blast: 2.5,
    effect: { kind: 'burning', seconds: 6 },
    style: 'propane',
    adds: 'fireball, sets on fire',
  },
  revolver: { dangerous: true, style: 'doorGun', adds: 'a gunshot' },
  springSnap: {
    dangerous: true,
    effect: { kind: 'snared', seconds: 2 },
    style: 'snap',
    adds: 'grabs the leg (stuck 2 s)',
  },
  battery: {
    dangerous: false,
    effect: { kind: 'stunned', seconds: 3 },
    style: 'snap',
    adds: 'electric shock (stunned)',
  },
  string: { dangerous: false, style: 'snap', adds: 'a tripwire' },
} as const satisfies Partial<Record<ItemKind, TrapPartDef>>;

export type TrapPartKind = keyof typeof TRAP_PARTS;

/** Which part decides the look, strongest first. */
const STYLE_ORDER: readonly TrapPartKind[] = [
  'explosive',
  'propaneTank',
  'revolver',
  'springSnap',
  'battery',
  'string',
];

/** Names by number of parts. */
export const TRAP_LEVEL_NAMES = ['Simple', 'Nasty', 'Deadly'] as const;

/** Most parts a trap can have. */
export const MAX_TRAP_PARTS = 3;

export function isTrapPart(kind: ItemKind): kind is TrapPartKind {
  return kind in TRAP_PARTS;
}

/** Placeable on its own (without crafting). */
export function isDangerousPart(kind: ItemKind): boolean {
  return isTrapPart(kind) && TRAP_PARTS[kind].dangerous;
}

/** Parts that make a trap: 1 dangerous part, or 2-3 parts with at least one dangerous. */
export function validTrap(parts: readonly ItemKind[]): parts is TrapPartKind[] {
  return (
    parts.length >= 1 &&
    parts.length <= MAX_TRAP_PARTS &&
    parts.every(isTrapPart) &&
    parts.some(isDangerousPart)
  );
}

/** Parts the trap item in your bag is made of: a crafted trap's parts, or a single part. */
export function trapParts(item: {
  kind: ItemKind;
  parts?: readonly ItemKind[];
}): ItemKind[] | null {
  if (item.kind === 'rigTrap') return item.parts ? [...item.parts] : null;
  return isDangerousPart(item.kind) ? [item.kind] : null;
}

export function trapStyle(parts: readonly ItemKind[]): TrapKind {
  for (const k of STYLE_ORDER) if (parts.includes(k)) return TRAP_PARTS[k].style;
  return 'snap';
}

/** Biggest blast radius among the parts, or 0. */
export function trapBlast(parts: readonly ItemKind[]): number {
  let r = 0;
  for (const k of parts)
    if (isTrapPart(k)) r = Math.max(r, (TRAP_PARTS[k] as TrapPartDef).blast ?? 0);
  return r;
}

export function trapEffects(
  parts: readonly ItemKind[],
): { kind: 'snared' | EffectKind; seconds: number }[] {
  const out: { kind: 'snared' | EffectKind; seconds: number }[] = [];
  for (const k of parts) {
    const e = isTrapPart(k) ? (TRAP_PARTS[k] as TrapPartDef).effect : undefined;
    if (e && !out.some((x) => x.kind === e.kind)) out.push(e);
  }
  return out;
}

/** "Nasty trap", "Deadly trap" (a single part keeps its own name). */
export function trapName(parts: readonly ItemKind[]): string {
  return `${TRAP_LEVEL_NAMES[Math.max(0, Math.min(parts.length, MAX_TRAP_PARTS) - 1)]} trap`;
}
