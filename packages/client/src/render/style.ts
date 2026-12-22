/** The game's art styles; Matt picks one for the whole game. */
export type ArtStyle = 'n64' | 'toon' | 'glossy' | 'comic';
export const ART_STYLES: Record<ArtStyle, string> = {
  n64: 'A. Retro N64 (baked shading)',
  toon: 'B. Cel-shaded cartoon',
  glossy: 'C. Glossy PS2-era',
  comic: 'D. Comic caricature',
};
/** The style the game is drawn in: Matt picked comic caricature (2026-12-21). */
export const GAME_ART_STYLE: ArtStyle = 'comic';
