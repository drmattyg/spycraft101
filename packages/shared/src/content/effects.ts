/** Status effects that can be on a spy. Snared (snap trap) stays its own simpler thing. */
export type EffectKind = 'burning' | 'stunned' | 'poisoned' | 'woozy' | 'webbed';

export interface EffectDef {
  name: string;
  /** How long it lasts once applied, seconds. Poison instead lasts until it bottoms out. */
  seconds: number;
  /** Damage per second while it lasts. */
  dps: number;
  /** Poison stops hurting at this health. */
  floorHp?: number;
  /** Can't walk or jump. */
  roots: boolean;
  /** Can't attack. */
  disarms: boolean;
}

export const EFFECTS: Record<EffectKind, EffectDef> = {
  burning: { name: 'On fire', seconds: 6, dps: 6, roots: false, disarms: false },
  stunned: { name: 'Stunned', seconds: 3, dps: 0, roots: true, disarms: true },
  poisoned: { name: 'Poisoned', seconds: 600, dps: 1.5, floorHp: 10, roots: false, disarms: false },
  // Woozy only blurs and sways your view (client side).
  woozy: { name: 'Woozy', seconds: 8, dps: 0, roots: false, disarms: false },
  webbed: { name: 'Webbed', seconds: 10, dps: 0, roots: true, disarms: false },
};

export const EFFECT_KINDS = Object.keys(EFFECTS) as EffectKind[];

/** Seconds left on each effect; 0 means not affected. */
export type EffectTimes = Record<EffectKind, number>;
