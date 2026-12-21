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

/** Every item kind some recipe uses. */
export const COMPONENT_KINDS: ReadonlySet<ItemKind> = new Set(
  RECIPES.flatMap((r) => r.needs.map((n) => n.kind)),
);

export type SelectionMatch =
  | { t: 'none' }
  | { t: 'exact'; recipe: Recipe }
  | { t: 'partial'; recipe: Recipe; add: { kind: ItemKind; count: number }[] };

/**
 * What a set of picked components makes: a recipe that uses exactly those, else the first
 * recipe they are part of (and what to add), else nothing.
 */
export function matchSelection(picked: readonly ItemKind[]): SelectionMatch {
  if (!picked.length) return { t: 'none' };
  const counts = new Map<ItemKind, number>();
  for (const k of picked) counts.set(k, (counts.get(k) ?? 0) + 1);
  let partial: SelectionMatch = { t: 'none' };
  for (const r of RECIPES) {
    const need = new Map(r.needs.map((n) => [n.kind, n.count]));
    const fits = [...counts].every(([k, c]) => c <= (need.get(k) ?? 0));
    if (!fits) continue;
    const add = r.needs
      .map((n) => ({ kind: n.kind, count: n.count - (counts.get(n.kind) ?? 0) }))
      .filter((n) => n.count > 0);
    if (!add.length) return { t: 'exact', recipe: r };
    if (partial.t === 'none') partial = { t: 'partial', recipe: r, add };
  }
  return partial;
}
