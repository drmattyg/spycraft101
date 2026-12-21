/** Furniture kinds. Each is a hiding spot and a trap anchor (phases 1.3 and 1.5). */
export type FurnitureMount = 'floor' | 'wall' | 'center';

export interface FurnitureDef {
  name: string;
  /** Width along the wall, height, depth out from the wall (metres). */
  size: { w: number; h: number; d: number };
  /** Blocks movement. */
  solid: boolean;
  mount: FurnitureMount;
  /** Height of the bottom edge above the floor, for wall-mounted pieces. */
  elevation: number;
  /** Chance a room has one. */
  chance: number;
  /** Placeholder colour until the art pass. */
  color: number;
  /** Can hide items. 'safe' needs a lockpick. */
  container: false | 'plain' | 'safe';
  /** E does something with it (the fire extinguisher). */
  usable?: true;
  /**
   * Where an opened container shows its items, matching its model: `out` metres
   * from the centre towards the front, `up` metres above its bottom, in a row
   * `width` metres wide. Without it, items sit just in front of the furniture.
   */
  itemSpot?: { out: number; up: number; width: number };
}

export const FURNITURE = {
  drawers: {
    name: 'Chest of drawers',
    size: { w: 1.1, h: 1.2, d: 0.5 },
    solid: true,
    mount: 'floor',
    elevation: 0,
    chance: 0.6,
    color: 0x8b5a2b,
    container: 'plain',
    // In the top drawer once it has slid out.
    itemSpot: { out: 0.38, up: 1.05, width: 0.9 },
  },
  tv: {
    name: 'TV',
    size: { w: 1.0, h: 1.1, d: 0.5 },
    solid: true,
    mount: 'floor',
    elevation: 0,
    chance: 0.4,
    color: 0x2b2b2b,
    container: 'plain',
    // On the floor of the cabinet under the set, behind its doors.
    itemSpot: { out: 0.05, up: 0.05, width: 0.8 },
  },
  rug: {
    name: 'Rug',
    size: { w: 3, h: 0.02, d: 2 },
    solid: false,
    mount: 'center',
    elevation: 0,
    chance: 0.5,
    color: 0x7a1f2b,
    container: false,
  },
  painting: {
    name: 'Painting',
    size: { w: 1.0, h: 0.8, d: 0.05 },
    solid: false,
    mount: 'wall',
    elevation: 1.3,
    chance: 0.5,
    color: 0xc9a227,
    container: 'safe',
    // On the shelf of the wall safe behind it.
    itemSpot: { out: 0.035, up: 0.18, width: 0.5 },
  },
  outlet: {
    name: 'Outlet',
    size: { w: 0.15, h: 0.12, d: 0.03 },
    solid: false,
    mount: 'wall',
    elevation: 0.3,
    chance: 0.5,
    color: 0xeeeeee,
    container: false,
  },
  extinguisher: {
    name: 'Fire extinguisher',
    size: { w: 0.3, h: 0.6, d: 0.2 },
    solid: false,
    mount: 'wall',
    elevation: 0.8,
    // Every room has one.
    chance: 1,
    color: 0xc02020,
    container: false,
    usable: true,
  },
} as const satisfies Record<string, FurnitureDef>;

export type FurnitureKind = keyof typeof FURNITURE;
export const FURNITURE_KINDS = Object.keys(FURNITURE) as FurnitureKind[];
