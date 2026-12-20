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
  pipe: { name: 'Lead pipe', color: 0x8a8f96 },
  // Guns: uses = rounds left. A fresh gun holds its weapon's `rounds`.
  handgun: { name: 'Handgun', uses: 12, color: 0x30333a },
  revolver: { name: 'Revolver', uses: 6, color: 0x5a4a3a },
  shotgun: { name: 'Shotgun', uses: 6, color: 0x6b3a1e },
  /** Reloads the gun you are holding when it runs dry. */
  ammo: { name: 'Ammo box', color: 0x4a6b30 },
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
export const ITEM_SPAWNS: { kind: ItemKind; count: number }[] = [
  { kind: 'key', count: 5 },
  { kind: 'pipe', count: 2 },
  { kind: 'handgun', count: 2 },
  { kind: 'revolver', count: 2 },
  { kind: 'shotgun', count: 1 },
  { kind: 'ammo', count: 6 },
];
