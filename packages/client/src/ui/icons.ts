import type { ItemKind } from '@spycraft/shared';

/** An emoji for every item, shown beside its name in the bag, hotbar, prompts and pickups. */
export const ICONS: Record<ItemKind | 'fists', string> = {
  fists: '👊',
  key: '🔑',
  pipe: '🔧',
  handgun: '🔫',
  revolver: '🤠',
  shotgun: '💥',
  smg: '🌪️',
  taser: '⚡',
  laser: '🔴',
  flamethrower: '🔥',
  blowgun: '🎯',
  rpg: '🚀',
  webShooter: '🕸️',
  fartGun: '💨',
  chickenGun: '🐔',
  cookedChicken: '🍗',
  ammo: '📦',
  string: '🧵',
  springSnap: '🌀',
  propaneTank: '🛢️',
  explosive: '🧨',
  battery: '🔋',
  rigTrap: '🪤',
  armor: '🦺',
  lockpick: '🗝️',
  snippers: '✂️',
  scanner: '📡',
  mcguffinDetector: '🧭',
  gizmo: '⚙️',
  nuclearCodes: '☢️',
  tape: '📼',
  chiliRecipe: '🌶️',
};

export const icon = (kind: ItemKind | 'fists'): string => ICONS[kind];
