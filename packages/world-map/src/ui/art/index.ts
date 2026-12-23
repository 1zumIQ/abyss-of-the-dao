/**
 * The painting: one zoom pyramid that holds both realms. Level z has 0.08 * 2^z
 * pixels per 亿里, in 1024 px tiles named level-column-row and counted from the
 * mortal world's north-west corner. The immortal realm lies north of it, in
 * negative rows. Levels 0 to 3 cover everything; finer ones cover the ground that
 * was painted closer, so the files present say how far each spot can be enlarged.
 */
const tiles = import.meta.glob<string>('./tiles/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });

export const TILE_PIXELS = 1024;
export const FINEST_LEVEL = 7;
/** Width of a level 0 tile in 亿里. */
export const TILE_UNITS = 12_800;
export const ORIGIN = { west: -5660, north: 6278 } as const;
/** The whole scroll as [west, south, east, north]. */
export const SCROLL = [-5660, -6522, 7140, 12_678] as const;

export function tileUrl(level: number, column: number, row: number): string | undefined {
  return tiles[`./tiles/${level}-${column}-${row}.avif`];
}

/** Where water, fire and mist may move, over the whole scroll, in the red, green and blue channels. */
export const effectsUrl = new URL('./effects.webp', import.meta.url).href;
/** 天机阁, which has no fixed place and drifts over the map. */
export const wandererUrl = new URL('./wanderer.webp', import.meta.url).href;
