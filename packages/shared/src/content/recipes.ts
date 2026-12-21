import type { ItemKind } from './items.ts';

export interface Recipe {
  id: string;
  name: string;
  /** Components used up, with counts. */
  needs: readonly { kind: ItemKind; count: number }[];
  makes: ItemKind;
}

export const RECIPES: readonly Recipe[] = [
  {
    id: 'doorGun',
    name: 'Door gun',
    needs: [
      { kind: 'string', count: 1 },
      { kind: 'revolver', count: 1 },
    ],
    makes: 'doorGunTrap',
  },
  {
    id: 'snap',
    name: 'Spring snap trap',
    needs: [{ kind: 'springSnap', count: 1 }],
    makes: 'snapTrap',
  },
  {
    id: 'propane',
    name: 'Propane trap',
    needs: [
      { kind: 'propaneTank', count: 1 },
      { kind: 'string', count: 1 },
    ],
    makes: 'propaneTrap',
  },
  {
    id: 'proxMine',
    name: 'Proximity mine',
    needs: [
      { kind: 'explosive', count: 1 },
      { kind: 'battery', count: 1 },
    ],
    makes: 'proxMineTrap',
  },
];

/** Missing components for a recipe given a bag's contents (empty when craftable). */
export function missingFor(
  r: Recipe,
  bag: readonly { kind: ItemKind }[],
): { kind: ItemKind; count: number }[] {
  const out: { kind: ItemKind; count: number }[] = [];
  for (const n of r.needs) {
    const have = bag.filter((i) => i.kind === n.kind).length;
    if (have < n.count) out.push({ kind: n.kind, count: n.count - have });
  }
  return out;
}
