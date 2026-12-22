import {
  ITEMS,
  MAX_TRAP_PARTS,
  MCGUFFINS,
  TRAP_PARTS,
  TUNING,
  WEAPONS,
  isDangerousPart,
  isMcguffin,
  isTrapPart,
  trapEffects,
  trapName,
  trapParts,
  validTrap,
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
  craft(parts: number[]): void;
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

  /** Crafts the picked parts into a trap, if they make one. */
  craftPicked(): void {
    const kinds = this.pickedKinds();
    if (kinds.length >= 2 && validTrap(kinds)) this.actions.craft([...this.picked]);
  }

  private pickedKinds(): ItemKind[] {
    return this.picked.map((id) => this.state.inventory.find((i) => i.id === id)!.kind);
  }

  /** Picks one more of a component kind, or clears that kind once all are picked. */
  private pick(kind: ItemKind): void {
    const owned = this.state.inventory.filter((i) => i.kind === kind);
    const free = owned.find((i) => !this.picked.includes(i.id));
    if (free && this.picked.length < MAX_TRAP_PARTS) this.picked.push(free.id);
    else this.picked = this.picked.filter((id) => !owned.some((i) => i.id === id));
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
    out.push(el('h3', 'Make a trap  (tap 2 or 3 parts, then Craft)'));
    const parts = inventory.filter((i) => isTrapPart(i.kind));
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
      if (isDangerousPart(kind)) t.classList.add('dangerous');
      onTap(t, () => this.pick(kind));
      partTiles.append(t);
    }
    if (kinds.length) out.push(partTiles);
    const picked = this.pickedKinds();
    const ok = picked.length >= 2 && validTrap(picked);
    const bar = el('div', '', 'craftbar');
    const go = el('button', 'Craft', 'craft');
    go.disabled = !ok;
    onTap(go, () => this.craftPicked());
    bar.append(el('span', craftHint(picked), 'what'), go);
    out.push(bar);
    const dmg = TUNING.traps.levelDamage;
    out.push(
      el(
        'p',
        `Damage: 1 part ${dmg[0]}, 2 parts ${dmg[1]}, 3 parts ${dmg[2]} (kills). ⚠️ parts work alone: T places them.`,
        'rules',
      ),
    );
    const legend = el('div', '', 'legend');
    for (const [kind, def] of Object.entries(TRAP_PARTS)) {
      legend.append(
        el(
          'div',
          `${icon(kind as ItemKind)} ${ITEMS[kind as ItemKind].name}${def.dangerous ? ' ⚠️' : ''}: ${def.adds}`,
        ),
      );
    }
    out.push(legend);

    // Traps ready to place.
    const ready = inventory.filter((i) => i.kind === 'rigTrap' || isDangerousPart(i.kind));
    out.push(el('h3', 'Traps ready  (T or TRAP places the selected one)'));
    if (!ready.length) out.push(el('p', 'None yet.', 'none'));
    const trapTiles = el('div', '', 'tiles');
    for (const it of ready) {
      const p = trapParts(it) ?? [];
      const name = it.kind === 'rigTrap' ? trapName(p) : ITEMS[it.kind].name;
      const t = tile(
        it.kind === 'rigTrap'
          ? p.includes('explosive')
            ? 'explosive'
            : (p.find(isDangerousPart) ?? 'rigTrap')
          : it.kind,
        name,
        it.kind === 'rigTrap' ? p.map((k) => icon(k)).join('') : undefined,
      );
      if (it.id === trap?.id) t.classList.add('selected');
      onTap(t, () => this.actions.selectTrap(it.id));
      trapTiles.append(t);
    }
    if (ready.length) out.push(trapTiles);

    // Everything else.
    const rest = inventory.filter(
      (i) =>
        !weaponOfItem(i.kind) && !isTrapPart(i.kind) && i.kind !== 'rigTrap' && !isMcguffin(i.kind),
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

/** What the picked parts make, or what is missing. */
function craftHint(picked: ItemKind[]): string {
  if (!picked.length) return 'Tap parts to combine them';
  if (!picked.some(isDangerousPart))
    return 'Add a ⚠️ part: explosive, propane, revolver or spring snap';
  if (picked.length === 1) return 'Add one or two more parts';
  const fx = trapEffects(picked)
    .map((e) => (e.kind === 'snared' ? 'stuck' : e.kind === 'burning' ? 'on fire' : e.kind))
    .join(', ');
  const dmg = TUNING.traps.levelDamage[picked.length - 1];
  return `Makes a ${trapName(picked)}: ${dmg} damage${fx ? `, ${fx}` : ''}`;
}
