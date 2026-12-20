import type { FurnitureKind } from './furniture.ts';
import type { ItemKind } from './items.ts';

/** Where a trap can be fixed. */
export type TrapAnchor = 'door' | FurnitureKind;

/** What sets a trap off. */
export type TrapTrigger = 'doorOpened' | 'steppedOn';

export interface TrapDef {
  name: string;
  /** The inventory item that is this trap before it is placed. */
  item: ItemKind;
  anchors: readonly TrapAnchor[];
  trigger: TrapTrigger;
  /** Door traps also need a piece of furniture in the room to mount the gun on. */
  needsMount: boolean;
  /** Damage on trigger. For gun traps, the weapon fired decides it instead. */
  damage: number;
  /** Gun traps fire this weapon from the mount toward the anchor. */
  fires?: 'revolver';
  /** Status effect applied to the victim, and for how long. */
  effect?: { kind: 'snared'; seconds: number };
  /** Short description for the crafting screen. */
  blurb: string;
}

export const TRAPS = {
  doorGun: {
    name: 'Door gun',
    item: 'doorGunTrap',
    anchors: ['door'],
    trigger: 'doorOpened',
    needsMount: true,
    damage: 0,
    fires: 'revolver',
    blurb: 'A revolver on a string. When the door opens it fires through the doorway.',
  },
  snap: {
    name: 'Spring snap',
    item: 'snapTrap',
    anchors: ['rug'],
    trigger: 'steppedOn',
    needsMount: false,
    damage: 30,
    effect: { kind: 'snared', seconds: 2 },
    blurb: 'Hidden under a rug. Whoever steps on it is hurt and stuck for 2 s.',
  },
} as const satisfies Record<string, TrapDef>;

export type TrapKind = keyof typeof TRAPS;

export function trapOfItem(kind: ItemKind): TrapKind | null {
  for (const [k, def] of Object.entries(TRAPS)) if (def.item === kind) return k as TrapKind;
  return null;
}
