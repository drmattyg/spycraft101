import {
  COMPONENT_KINDS,
  ITEMS,
  MCGUFFINS,
  RECIPES,
  TRAPS,
  WEAPONS,
  isMcguffin,
  matchSelection,
  missingFor,
  trapOfItem,
  weaponOfItem,
  type Item,
  type ItemKind,
} from '@spycraft/shared';
import { icon } from './icons.ts';

/** Runs on a tap or a click, once, without letting it reach the game underneath. */
export function onTap(el: HTMLElement, fn: () => void): void {
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    fn();
  });
  el.addEventListener('touchend', (e) => {
    e.preventDefault();
    e.stopPropagation();
    fn();
  });
  el.addEventListener('mousedown', (e) => e.stopPropagation());
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  cls = '',
): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), { textContent: text, className: cls });
}

export interface BagState {
  inventory: readonly Item[];
  equipped: number | null;
  /** The trap T places. */
  trap: Item | undefined;
}

export interface BagActions {
  equip(itemId: number | null): void;
  craft(recipe: string): void;
  selectTrap(itemId: number): void;
}

/** Items you can switch to: fists, then carried weapons in pickup order. */
export function weaponSlots(inventory: readonly Item[]): (Item | null)[] {
  return [null, ...inventory.filter((i) => weaponOfItem(i.kind))];
}

/** A square tile: big emoji, name, and an optional count or rounds badge. */
function tile(kind: ItemKind | 'fists', name: string, badge?: string | number): HTMLButtonElement {
  const b = el('button', '', 'tile');
  b.append(el('span', icon(kind), 'icon'), el('span', name, 'name'));
  if (badge !== undefined) b.append(el('span', String(badge), 'badge'));
  return b;
}

/**
 * The Minecraft-style flyout bag: guns on top, then trap crafting (tap parts to pick them,
 * then Craft), traps ready to place, and everything else.
 */
export class Bag {
  readonly root = el('div');
  /** Components picked for crafting, as item ids. */
  private picked: number[] = [];
  private key = '';
  private state: BagState = { inventory: [], equipped: null, trap: undefined };

  constructor(
    private readonly actions: BagActions,
    private readonly close: HTMLButtonElement,
  ) {
    this.root.id = 'bag';
    this.root.hidden = true;
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  toggle(): void {
    this.root.hidden = !this.root.hidden;
    this.picked = [];
    this.key = '';
    this.draw();
  }

  update(state: BagState): void {
    this.state = state;
    // Drop picks for items that have left the bag (crafted, dropped).
    this.picked = this.picked.filter((id) => state.inventory.some((i) => i.id === id));
    this.draw();
  }

  /** Crafts what the picked parts make, if anything. */
  craftPicked(): void {
    const m = matchSelection(this.pickedKinds());
    if (m.t === 'exact') this.actions.craft(m.recipe.id);
  }

  private pickedKinds(): ItemKind[] {
    return this.picked.map((id) => this.state.inventory.find((i) => i.id === id)!.kind);
  }

  /** Picks one more of a component kind, or clears that kind once all are picked. */
  private pick(kind: ItemKind): void {
    const owned = this.state.inventory.filter((i) => i.kind === kind);
    const free = owned.find((i) => !this.picked.includes(i.id));
    if (free) this.picked.push(free.id);
    else this.picked = this.picked.filter((id) => !owned.some((i) => i.id === id));
    this.key = '';
    this.draw();
  }

  /** Picks the parts a recipe needs from the bag. */
  private pickRecipe(id: string): void {
    const r = RECIPES.find((x) => x.id === id)!;
    this.picked = [];
    for (const n of r.needs) {
      const have = this.state.inventory.filter((i) => i.kind === n.kind).slice(0, n.count);
      this.picked.push(...have.map((i) => i.id));
    }
    this.key = '';
    this.draw();
  }

  private draw(): void {
    const { inventory, equipped, trap } = this.state;
    const key = JSON.stringify([inventory, equipped, trap?.id, this.picked, this.root.hidden]);
    if (this.root.hidden || key === this.key) return;
    this.key = key;
    const out: HTMLElement[] = [this.close, el('h2', '🎒 Bag')];

    // Mcguffins first: the point of the game.
    const held = inventory.filter((i) => isMcguffin(i.kind));
    out.push(el('h3', `Mcguffins  ${held.length}/${MCGUFFINS.length}`));
    const mc = el('div', '', 'tiles');
    for (const kind of MCGUFFINS) {
      const have = held.some((i) => i.kind === kind);
      const t = tile(kind, ITEMS[kind].name.replace(/^The /, ''));
      t.disabled = true;
      t.classList.add(have ? 'mcguffin' : 'missing');
      mc.append(t);
    }
    out.push(mc);

    // Guns.
    out.push(el('h3', 'Weapons  (tap to hold)'));
    const guns = el('div', '', 'tiles');
    weaponSlots(inventory).forEach((it, n) => {
      const w = WEAPONS[it ? weaponOfItem(it.kind)! : 'fists'];
      const t = tile(it?.kind ?? 'fists', w.name, it?.uses);
      t.dataset.slot = String(n + 1);
      if ((it?.id ?? null) === equipped) t.classList.add('selected');
      onTap(t, () => this.actions.equip(it?.id ?? null));
      guns.append(t);
    });
    out.push(guns);

    // Crafting.
    out.push(el('h3', 'Make a trap  (tap the parts, then Craft)'));
    const parts = inventory.filter((i) => COMPONENT_KINDS.has(i.kind));
    const kinds = [...new Set(parts.map((i) => i.kind))];
    if (!kinds.length) out.push(el('p', 'No trap parts yet. Search drawers and cabinets.', 'none'));
    const partTiles = el('div', '', 'tiles');
    for (const kind of kinds) {
      const have = parts.filter((i) => i.kind === kind).length;
      const n = this.picked.filter(
        (id) => inventory.find((i) => i.id === id)?.kind === kind,
      ).length;
      const t = tile(kind, ITEMS[kind].name, have > 1 ? `${n}/${have}` : undefined);
      if (n > 0) t.classList.add('picked');
      onTap(t, () => this.pick(kind));
      partTiles.append(t);
    }
    if (kinds.length) out.push(partTiles);
    const m = matchSelection(this.pickedKinds());
    const bar = el('div', '', 'craftbar');
    const go = el('button', 'Craft', 'craft');
    go.disabled = m.t !== 'exact';
    onTap(go, () => this.craftPicked());
    const what =
      m.t === 'exact'
        ? `${icon(m.recipe.makes)} Makes a ${ITEMS[m.recipe.makes].name}`
        : m.t === 'partial'
          ? `Add ${m.add.map((a) => `${icon(a.kind)} ${ITEMS[a.kind].name}`).join(' + ')} for a ${ITEMS[m.recipe.makes].name}`
          : this.picked.length
            ? 'Those parts don’t make anything'
            : 'Pick parts, or tap a recipe below';
    bar.append(el('span', what, 'what'), go);
    out.push(bar);
    const recipes = el('div', '', 'recipes');
    RECIPES.forEach((r, n) => {
      const missing = missingFor(r, inventory);
      const row = el('button', '', `recipe${missing.length ? '' : ' ready'}`);
      const needs = r.needs.map((x) => `${icon(x.kind)} ${ITEMS[x.kind].name}`).join(' + ');
      const trapKind = trapOfItem(r.makes);
      row.append(
        el('b', `${icon(r.makes)} ${r.name}  [${n + 1}]`),
        el('span', `${needs}`, 'needs'),
      );
      if (trapKind) row.append(el('span', TRAPS[trapKind].blurb, 'blurb'));
      if (missing.length)
        row.append(
          el('span', `Missing: ${missing.map((x) => ITEMS[x.kind].name).join(', ')}`, 'missing'),
        );
      onTap(row, () => this.pickRecipe(r.id));
      recipes.append(row);
    });
    out.push(recipes);

    // Traps ready to place.
    const ready = inventory.filter((i) => trapOfItem(i.kind));
    out.push(el('h3', 'Traps ready  (T or TRAP places the selected one)'));
    if (!ready.length) out.push(el('p', 'None yet.', 'none'));
    const trapTiles = el('div', '', 'tiles');
    for (const it of ready) {
      const t = tile(it.kind, ITEMS[it.kind].name);
      if (it.id === trap?.id) t.classList.add('selected');
      onTap(t, () => this.actions.selectTrap(it.id));
      trapTiles.append(t);
    }
    if (ready.length) out.push(trapTiles);

    // Everything else.
    const rest = inventory.filter(
      (i) =>
        !weaponOfItem(i.kind) &&
        !trapOfItem(i.kind) &&
        !COMPONENT_KINDS.has(i.kind) &&
        !isMcguffin(i.kind),
    );
    out.push(el('h3', 'Other things'));
    if (!rest.length) out.push(el('p', 'Nothing else.', 'none'));
    const restTiles = el('div', '', 'tiles');
    for (const it of rest) {
      const t = tile(it.kind, ITEMS[it.kind].name, it.uses);
      if (isMcguffin(it.kind)) t.classList.add('mcguffin');
      t.disabled = true;
      restTiles.append(t);
    }
    if (rest.length) out.push(restTiles);
    this.root.replaceChildren(...out);
  }
}

/** Always-on weapon bar at the bottom: tap a weapon to hold it, 🎒 opens the bag. */
export class Hotbar {
  readonly root = el('div');
  private key = '';

  constructor(
    private readonly actions: BagActions,
    private readonly openBag: () => void,
  ) {
    this.root.id = 'hotbar';
  }

  update(state: BagState): void {
    const slots = weaponSlots(state.inventory);
    const key = JSON.stringify([slots, state.equipped, state.inventory.length]);
    if (key === this.key) return;
    this.key = key;
    const tiles: HTMLElement[] = slots.map((it, n) => {
      const kind = it ? weaponOfItem(it.kind)! : 'fists';
      const t = tile(it?.kind ?? 'fists', WEAPONS[kind].name, it?.uses);
      t.dataset.slot = String(n + 1);
      t.title = `${WEAPONS[kind].name} [${n + 1}]`;
      if ((it?.id ?? null) === state.equipped) t.classList.add('selected');
      onTap(t, () => this.actions.equip(it?.id ?? null));
      return t;
    });
    const bag = el('button', '', 'tile bagbutton');
    bag.append(el('span', '🎒', 'icon'), el('span', 'Bag', 'name'));
    bag.append(el('span', String(state.inventory.length), 'badge'));
    onTap(bag, this.openBag);
    this.root.replaceChildren(...tiles, bag);
  }
}
