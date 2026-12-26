import {
  ITEMS,
  MAX_TRAP_LEVEL,
  MCGUFFINS,
  TRAPS,
  TRAP_LEVELS,
  WEAPONS,
  isMcguffin,
  isTrapKind,
  trapLabel,
  trapLevel,
  weaponOfItem,
  type Item,
  type ItemKind,
  type TrapKind,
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
 * The Minecraft-style flyout bag: mcguffins, guns, traps (tap one to pick it
 * for T, Upgrade raises it a level with a trap upgrade), and everything else.
 */
export class Bag {
  readonly root = el('div');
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
    this.key = '';
    this.draw();
  }

  update(state: BagState): void {
    this.state = state;
    this.draw();
  }

  /** Upgrades the picked trap with a trap upgrade, if it can go higher. */
  craftPicked(): void {
    const { trap, inventory } = this.state;
    const up = inventory.find((i) => i.kind === 'trapUpgrade');
    if (trap && up && trapLevel(trap) < MAX_TRAP_LEVEL) this.actions.craft([trap.id, up.id]);
  }

  private draw(): void {
    const { inventory, equipped, trap } = this.state;
    const key = JSON.stringify([inventory, equipped, trap?.id, this.root.hidden]);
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

    // Traps: pick one for T; a trap upgrade raises it a level.
    const traps = inventory.filter((i) => isTrapKind(i.kind));
    const ups = inventory.filter((i) => i.kind === 'trapUpgrade').length;
    out.push(el('h3', 'Traps  (tap one, then T or TRAP sets it)'));
    if (!traps.length) out.push(el('p', 'No traps yet. Search drawers and cabinets.', 'none'));
    const trapTiles = el('div', '', 'tiles');
    for (const it of traps) {
      const level = trapLevel(it);
      const t = tile(it.kind, TRAPS[it.kind as TrapKind].name, `L${level}`);
      t.classList.add(`level${level}`);
      if (it.id === trap?.id) t.classList.add('selected');
      onTap(t, () => this.actions.selectTrap(it.id));
      trapTiles.append(t);
    }
    if (traps.length) out.push(trapTiles);
    const bar = el('div', '', 'craftbar');
    const go = el('button', 'Upgrade', 'craft');
    const level = trap && isTrapKind(trap.kind) ? trapLevel(trap) : 0;
    go.disabled = !trap || !ups || level >= MAX_TRAP_LEVEL;
    onTap(go, () => this.craftPicked());
    bar.append(el('span', upgradeHint(trap, ups), 'what'), go);
    out.push(bar);
    out.push(
      el(
        'p',
        `${TRAP_LEVELS.names[0]}: blinks, easy to spot. ${TRAP_LEVELS.names[1]}: seen only up close. ${TRAP_LEVELS.names[2]}: hidden, kills. Higher levels take longer to set.`,
        'rules',
      ),
    );
    const legend = el('div', '', 'legend');
    for (const [kind, def] of Object.entries(TRAPS)) {
      legend.append(
        el('div', `${icon(kind as ItemKind)} ${def.name}: ${def.does} (${def.damage.join(' / ')})`),
      );
    }
    out.push(legend);

    // Everything else.
    const rest = inventory.filter(
      (i) => !weaponOfItem(i.kind) && !isTrapKind(i.kind) && !isMcguffin(i.kind),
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

/** What Upgrade does now, or what is missing. */
function upgradeHint(trap: Item | undefined, ups: number): string {
  const have = `${icon('trapUpgrade')} ${ups} upgrade${ups === 1 ? '' : 's'}`;
  if (!trap || !isTrapKind(trap.kind)) return `${have}. Find a trap to upgrade.`;
  const level = trapLevel(trap);
  if (level >= MAX_TRAP_LEVEL) return `${trapLabel(trap.kind, level)} is as strong as it gets.`;
  if (!ups) return `${have}. Find one to make a level ${level + 1} trap.`;
  const next = (level + 1) as 2 | 3;
  return `${have}: ${trapLabel(trap.kind, next)}, ${TRAPS[trap.kind].damage[next - 1]} damage`;
}
