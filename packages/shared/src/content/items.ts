/** Things a player can carry. Weapons, components, scanner and mcguffins join this table in later phases. */
export interface ItemDef {
  name: string;
  /** Uses before it is used up; omitted means unlimited. */
  uses?: number;
  /** Placeholder colour for the floor pickup. */
  color: number;
  /** One of the four objectives. */
  mcguffin?: true;
}

export const ITEMS = {
  key: { name: 'Key', uses: 3, color: 0xe0c040 },
  pipe: { name: 'Lead pipe', color: 0x8a8f96 },
  // Guns: uses = rounds left. A fresh gun holds its weapon's `rounds`.
  handgun: { name: 'Handgun', uses: 12, color: 0x30333a },
  revolver: { name: 'Revolver', uses: 6, color: 0x5a4a3a },
  shotgun: { name: 'Shotgun', uses: 6, color: 0x6b3a1e },
  smg: { name: 'Submachine gun', uses: 30, color: 0x26282c },
  taser: { name: 'Taser', uses: 4, color: 0xe0c020 },
  laser: { name: 'Laser gun', uses: 12, color: 0xd02060 },
  flamethrower: { name: 'Flamethrower', uses: 60, color: 0x9a3a10 },
  blowgun: { name: 'Poison blowgun', uses: 6, color: 0x6a8a3a },
  rpg: { name: 'RPG', uses: 2, color: 0x4a5a2a },
  webShooter: { name: 'Web shooter', uses: 4, color: 0xe8e8f0 },
  fartGun: { name: 'Fart gun', uses: 6, color: 0x8aa040 },
  chickenGun: { name: 'Chicken gun', uses: 6, color: 0xf0e0b0 },
  /** What is left of a chicken you shot. E eats it: health back and poison gone. */
  cookedChicken: { name: 'Cooked chicken', color: 0xc08040 },
  /** Reloads the gun you are holding when it runs dry. */
  ammo: { name: 'Ammo box', color: 0x4a6b30 },
  // Traps (content/traps.ts). The item's level says how strong; T sets it in the right spot.
  bearTrap: { name: 'Bear trap', color: 0x7a7a80 },
  propaneTrap: { name: 'Propane trap', color: 0x3070c0 },
  anvilTrap: { name: 'Anvil trap', color: 0x2a2a30 },
  proxMine: { name: 'Proximity mine', color: 0x5a6a3a },
  /** Raises a trap one level (up to 3). Pick both in the bag. */
  trapUpgrade: { name: 'Trap upgrade', color: 0xc0a030 },
  /** Worn as soon as you pick it up: takes a quarter off the next hit, then it is spent. */
  armor: { name: 'Body armor', color: 0x4a5560 },
  /** Opens locked doors quietly and cracks wall safes. A use is spent on each success. */
  lockpick: { name: 'Lockpick', uses: 4, color: 0xb0b0c0 },
  /** Disarm a trap on a door or under a rug. A use is spent on each attempt. */
  snippers: { name: 'Snippers', uses: 3, color: 0xc04040 },
  /** Points to the nearest mcguffin no one is carrying, and beeps faster as you get close. */
  mcguffinDetector: { name: 'Mcguffin detector', color: 0x40c0a0 },
  /** Reveals traps in your room for a few seconds. */
  scanner: { name: 'Trap scanner', uses: 3, color: 0x30a0c0 },
  // The match objectives (CONTENT.md, M1 set).
  gizmo: { name: 'The gizmo', color: 0xffd700, mcguffin: true },
  nuclearCodes: { name: 'The nuclear codes', color: 0xffd700, mcguffin: true },
  tape: { name: 'The tape', color: 0xffd700, mcguffin: true },
  chiliRecipe: { name: 'The best damn chili recipe in the world', color: 0xffd700, mcguffin: true },
} as const satisfies Record<string, ItemDef>;

export type ItemKind = keyof typeof ITEMS;

/** The four mcguffins every M1 match hides. */
export const MCGUFFINS: readonly ItemKind[] = ['gizmo', 'nuclearCodes', 'tape', 'chiliRecipe'];

export function isMcguffin(kind: ItemKind): boolean {
  return (ITEMS[kind] as ItemDef).mcguffin === true;
}

export function isItemKind(v: unknown): v is ItemKind {
  return typeof v === 'string' && Object.hasOwn(ITEMS, v);
}

/** One carried or placed item. */
export interface Item {
  id: number;
  kind: ItemKind;
  /** Uses left, for items that have them. */
  uses?: number;
  /** A trap's level, 1-3 (missing means 1). */
  level?: number;
}

/** How many of each item a match scatters around the building. */
export const ITEM_SPAWNS: { kind: ItemKind; count: number }[] = [
  { kind: 'key', count: 5 },
  { kind: 'pipe', count: 2 },
  { kind: 'handgun', count: 4 },
  { kind: 'revolver', count: 3 },
  { kind: 'shotgun', count: 3 },
  { kind: 'smg', count: 2 },
  { kind: 'taser', count: 2 },
  { kind: 'laser', count: 2 },
  { kind: 'flamethrower', count: 2 },
  { kind: 'blowgun', count: 2 },
  { kind: 'rpg', count: 1 },
  { kind: 'webShooter', count: 2 },
  { kind: 'fartGun', count: 2 },
  { kind: 'chickenGun', count: 2 },
  { kind: 'ammo', count: 16 },
  { kind: 'bearTrap', count: 4 },
  { kind: 'propaneTrap', count: 4 },
  { kind: 'anvilTrap', count: 4 },
  { kind: 'proxMine', count: 4 },
  { kind: 'trapUpgrade', count: 8 },
  { kind: 'scanner', count: 3 },
  { kind: 'lockpick', count: 4 },
  { kind: 'snippers', count: 4 },
  { kind: 'armor', count: 6 },
  { kind: 'mcguffinDetector', count: 3 },
];
