/** Playable characters. Placeholder colours until the art pass (see docs/CONTENT.md). */
export const AVATARS = {
  walther: { name: 'Walther', color: 0x1b1b24, accent: 0xf2f2f2 },
  ginger: { name: 'Ginger', color: 0xd9531e, accent: 0x2a2a2a },
} as const;

export type AvatarId = keyof typeof AVATARS;

export const AVATAR_IDS = Object.keys(AVATARS) as AvatarId[];

export function isAvatarId(v: unknown): v is AvatarId {
  return typeof v === 'string' && Object.hasOwn(AVATARS, v);
}
