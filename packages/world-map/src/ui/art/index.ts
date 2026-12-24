import { CUTOUTS } from './cutouts';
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

/** A piece of ground in 亿里. */
type Ground = readonly [west: number, south: number, east: number, north: number];

/** The squares of a level whose tiles, with what they show beyond their edges, touch a piece of ground, row by row from the north-west. */
export function squaresOver(level: number, [west, south, east, north]: Ground) {
  const units = TILE_UNITS / 2 ** level;
  const beyond = (units * TILE_OVERLAP) / TILE_PIXELS;
  const column = (value: number) => Math.floor((value - ORIGIN.west) / units);
  const row = (value: number) => Math.floor((ORIGIN.north - value) / units);
  const squares: { key: string; column: number; row: number }[] = [];
  for (let j = row(north + beyond); j <= row(south - beyond); j += 1) {
    for (let i = column(west - beyond); i <= column(east + beyond); i += 1) squares.push({ key: `${level}/${i}/${j}`, column: i, row: j });
  }
  return squares;
}

/** Leaves out of a view's tiles, coarse to fine, those that finer ones hide. `full` tells which of them cover all of their square. */
export function unhidden<Tile extends Readonly<{ key: string; level: number; west: number; north: number; units: number }>>(tiles: readonly Tile[], [west, south, east, north]: Ground, full: (tile: Tile) => boolean): Tile[] {
  const covered = new Set<string>();
  return [...tiles].reverse().filter((tile) => {
    const seen: Ground = [Math.max(west, tile.west), Math.max(south, tile.north - tile.units), Math.min(east, tile.west + tile.units), Math.min(north, tile.north)];
    const hidden = squaresOver(tile.level + 1, seen).every(({ key }) => covered.has(key));
    if (hidden || full(tile)) covered.add(tile.key);
    return !hidden;
  }).reverse();
}

/**
 * How the paint moves, window by window and coarse to fine. Red and green hold its way and
 * pace; blue is at its middle where the paint stands still, above it where something other than
 * water runs, and below it on water, the lower the farther from the shore.
 */
const moving = import.meta.glob<string>('./motion/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
export const MOTION_WINDOWS = Object.entries(MOTION).map(([id, at]) => ({ key: `motion/${id}`, url: moving[`./motion/${id}.avif`], at })).sort((a, b) => b.at[2] - a.at[2]);

/** What stands before water, mist and spray, outlined as finely as it is painted: white where it is solid. Only the places have one. */
const standing = import.meta.glob<string>('./fronts/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
export const FRONTS = Object.entries(MOTION).flatMap(([id, at]) => {
  const url = standing[`./fronts/${id}.avif`];
  return url ? [{ key: `fronts/${id}`, url, at, grey: true }] : [];
});

/** What was cut out of the painting to move by itself, place by place. */
const sheets = import.meta.glob<string>('./cutouts/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
export const SHEETS = Object.entries(CUTOUTS).map(([id, sheet]) => ({ key: `cutouts/${id}`, url: sheets[`./cutouts/${id}.avif`], ...sheet }));

/** Where water, fire and mist may move, over the whole scroll, in the red, green and blue channels. */
export const effectsUrl = new URL('./effects.webp', import.meta.url).href;
/** The sea and the great lakes of the mortal world: how far the coast is, and how much surf runs up it. */
export const seaUrl = new URL('./sea.webp', import.meta.url).href;
/** 天机阁, which has no fixed place and drifts over the map. */
export const wandererUrl = new URL('./wanderer.webp', import.meta.url).href;
