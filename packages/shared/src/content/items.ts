/** Things a player can carry. Weapons, components, scanner and mcguffins join this table in later phases. */
export interface ItemDef {
  name: string;
  /** Uses before it is used up; omitted means unlimited. */
  uses?: number;
  /** Placeholder colour for the floor pickup. */
  color: number;
}

export const ITEMS = {
  key: { name: 'Key', uses: 3, color: 0xe0c040 },
} as const satisfies Record<string, ItemDef>;

export type ItemKind = keyof typeof ITEMS;

export function isItemKind(v: unknown): v is ItemKind {
  return typeof v === 'string' && Object.hasOwn(ITEMS, v);
}

/** One carried or placed item. */
export interface Item {
  id: number;
  kind: ItemKind;
  /** Uses left, for items that have them. */
  uses?: number;
}

/** How many of each item a match scatters around the building. */
export const ITEM_SPAWNS: { kind: ItemKind; count: number }[] = [{ kind: 'key', count: 5 }];
