/** Playable characters. Placeholder colours until the art pass (see docs/CONTENT.md). */
export const AVATARS = {
  walther: { name: 'Walther', color: 0x1b1b24, accent: 0xf2f2f2 },
  ginger: { name: 'Ginger', color: 0xd9531e, accent: 0x2a2a2a },
  foxy: { name: 'Foxy', color: 0x2050c0, accent: 0xf0a020 },
  fembot: { name: 'Fembot 2048', color: 0xf080b0, accent: 0xffffff },
  mcfly: { name: 'Spy Guy McFly', color: 0x202024, accent: 0x111111 },
  inspector: { name: 'Inspector', color: 0xb89a68, accent: 0x6a5030 },
} as const;

export type AvatarId = keyof typeof AVATARS;

export const AVATAR_IDS = Object.keys(AVATARS) as AvatarId[];

export function isAvatarId(v: unknown): v is AvatarId {
  return typeof v === 'string' && Object.hasOwn(AVATARS, v);
}
