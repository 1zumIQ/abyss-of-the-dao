import { MOTION } from './motion';

/**
 * The painting: one zoom pyramid that holds both realms. Level z has 0.08 * 2^z
 * pixels per 亿里, in tiles named level-column-row and counted from the mortal
 * world's north-west corner. Each covers a square of 1024 px and shows a little of
 * the ground beyond it. The immortal realm lies north of the mortal one, in
 * negative rows. Levels 0 to 3 cover everything; finer ones cover the ground that
 * was painted closer, so the files present say how far each spot can be enlarged.
 */
const tiles = import.meta.glob<string>('./tiles/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });

export const TILE_PIXELS = 1024;
/** Pixels a tile shows beyond each edge of its square. */
export const TILE_OVERLAP = 12;
export const FINEST_LEVEL = 7;
/** Width of a level 0 tile in 亿里. */
export const TILE_UNITS = 12_800;
export const ORIGIN = { west: -5660, north: 6278 } as const;
/** The whole scroll as [west, south, east, north]. */
export const SCROLL = [-5660, -6522, 7140, 12_678] as const;

export function tileUrl(level: number, column: number, row: number): string | undefined {
  return tiles[`./tiles/${level}-${column}-${row}.avif`];
}

/** The nine squares around a tile, row by row from the north-west: a bit is set where the scroll goes on without paint of this level. */
export function bareAround(level: number, column: number, row: number): number {
  const side = 2 ** level;
  let bits = 0;
  for (let square = 0; square < 9; square += 1) {
    const [i, j] = [column + (square % 3) - 1, row + Math.floor(square / 3) - 1];
    if (i >= 0 && i < side && j >= -side / 2 && j < side && !tileUrl(level, i, j)) bits |= 1 << square;
  }
  return bits;
}

/**
 * How the paint moves, window by window and coarse to fine. Red and green hold its way and
 * pace; blue is at its middle where the paint stands still, above it where it runs and
 * below it on open water.
 */
const moving = import.meta.glob<string>('./motion/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
export const MOTION_WINDOWS = Object.entries(MOTION).map(([id, at]) => ({ key: `motion/${id}`, url: moving[`./motion/${id}.avif`], at })).sort((a, b) => b.at[2] - a.at[2]);

/** Where water, fire and mist may move, over the whole scroll, in the red, green and blue channels. */
export const effectsUrl = new URL('./effects.webp', import.meta.url).href;
/** 天机阁, which has no fixed place and drifts over the map. */
export const wandererUrl = new URL('./wanderer.webp', import.meta.url).href;
