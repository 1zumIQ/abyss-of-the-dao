import type { Extent } from '@daoyuan/world-map/atlas';
import { CUTOUTS } from './cutouts';
import { MOTION } from './motion';
import { WONDERS } from './wonders';

/**
 * The painting: one zoom pyramid that holds both realms. Level z has 0.08 * 2^z
 * pixels per 亿里, in tiles named level-column-row and counted from the mortal
 * world's north-west corner. Each covers a square of 1024 px and shows a little of
 * the ground beyond it. The immortal realm lies north of the mortal one, in
 * negative rows. Levels 0 to 3 cover everything; finer ones cover the ground that
 * was painted closer, so the files present say how far each spot can be enlarged.
 */
const painted = import.meta.glob<string>('./tiles/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });

export const TILE_PIXELS = 1024;
/** Pixels a tile shows beyond each edge of its square. */
export const TILE_OVERLAP = 12;
export const FINEST_LEVEL = 7;
/** Levels up to this one cover the whole scroll. */
export const WHOLE_LEVEL = 3;
/** Width of a level 0 tile in 亿里. */
export const TILE_UNITS = 12_800;
export const ORIGIN = { west: -5660, north: 6278 } as const;
/** The whole scroll. */
export const SCROLL: Extent = [-5660, -6522, 7140, 12_678];

/** Pixels per 亿里 at a level. */
export const scaleOf = (level: number) => (TILE_PIXELS / TILE_UNITS) * 2 ** level;
/** The level that has so many pixels per 亿里, whole or between two. */
export const levelOf = (scale: number) => Math.log2(scale / scaleOf(0));

/**
 * How a picture lies on the graphics card, where it can in much less memory: `packed` as a painting without anything transparent,
 * in which nobody sees a colour that is a step or two off; with its colours `apart`, for a map in which each is a number of its
 * own, that would show when it is enlarged; or `grey`, its red alone. `exact` keeps it as it is.
 */
export type Keeping = 'exact' | 'packed' | 'apart' | 'grey';
/** A picture to load, and how it is kept. One with a `width` may be loaded with fewer pixels across than its file has. */
export type Picture = Readonly<{ key: string; url: string; keeping: Keeping; width?: number }>;
/** A tile with what it shows beyond its square: its north-west corner and its width, in 亿里. */
export type Tile = Picture & Readonly<{
  level: number;
  west: number;
  north: number;
  units: number;
  /** The square it paints. */
  square: number;
  /** The nine squares around it, row by row from the north-west: a bit is set where the scroll goes on without paint of this level. */
  bare: number;
}>;

/** The number of a square, in a level that may be one finer than the finest and a step beyond the scroll. A view asks for hundreds of them in every frame that it moves, so they are no text. */
const squareAt = (level: number, column: number, row: number) => (level * 1024 + row + 512) * 1024 + column + 1;

/** Every tile there is, by its square. */
const TILES: ReadonlyMap<number, Tile> = (() => {
  const squares = Object.entries(painted).map(([path, url]) => {
    const [level, column, row] = /(\d+)-(\d+)-(-?\d+)\.avif$/.exec(path)?.slice(1).map(Number) ?? [];
    return { square: squareAt(level, column, row), url, level, column, row };
  });
  const known = new Set(squares.map(({ square }) => square));
  return new Map(squares.map(({ square, url, level, column, row }) => {
    const side = 2 ** level;
    let bare = 0;
    for (let beside = 0; beside < 9; beside += 1) {
      const [i, j] = [column + (beside % 3) - 1, row + Math.floor(beside / 3) - 1];
      if (i >= 0 && i < side && j >= -side / 2 && j < side && !known.has(squareAt(level, i, j))) bare |= 1 << beside;
    }
    const units = TILE_UNITS / side;
    const beyond = (units * TILE_OVERLAP) / TILE_PIXELS;
    return [square, { key: `${level}/${column}/${row}`, url, keeping: 'packed', square, level, west: ORIGIN.west + column * units - beyond, north: ORIGIN.north - row * units + beyond, units: units + 2 * beyond, bare }];
  }));
})();

/** The tile that a level paints a spot with. */
export function tileAt(level: number, east: number, north: number): Tile | undefined {
  const units = TILE_UNITS / 2 ** level;
  return TILES.get(squareAt(level, Math.floor((east - ORIGIN.west) / units), Math.floor((ORIGIN.north - north) / units)));
}

/** The squares of a level whose tiles, with what they show beyond their edges, touch a piece of ground, row by row from the north-west. */
function squaresOver(level: number, [west, south, east, north]: Extent): number[] {
  const units = TILE_UNITS / 2 ** level;
  const beyond = (units * TILE_OVERLAP) / TILE_PIXELS;
  const column = (value: number) => Math.floor((value - ORIGIN.west) / units);
  const row = (value: number) => Math.floor((ORIGIN.north - value) / units);
  const squares: number[] = [];
  for (let j = row(north + beyond); j <= row(south - beyond); j += 1) {
    for (let i = column(west - beyond); i <= column(east + beyond); i += 1) squares.push(squareAt(level, i, j));
  }
  return squares;
}

/** A tile as a view shows it, with the squares of the next level that hide all of that together. */
export type SeenTile = Tile & Readonly<{ hiders: readonly number[] }>;

/** The tiles that show on a piece of ground, from the coarsest to a `finest` level and each level from the north-west on. */
export function tilesOver(finest: number, ground: Extent): SeenTile[] {
  const [west, south, east, north] = ground;
  return Array.from({ length: finest + 1 }, (_, level) => squaresOver(level, ground)).flat().flatMap((square) => {
    const tile = TILES.get(square);
    return tile ? [{ ...tile, hiders: squaresOver(tile.level + 1, [Math.max(west, tile.west), Math.max(south, tile.north - tile.units), Math.min(east, tile.west + tile.units), Math.min(north, tile.north)]) }] : [];
  });
}

/** Leaves out of a view's tiles, coarse to fine, those that finer ones hide. `full` tells which of them cover all of their square. */
export function unhidden<Shown extends Readonly<{ tile: SeenTile }>>(shown: readonly Shown[], full: (each: Shown) => boolean): Shown[] {
  const covered = new Set<number>();
  return [...shown].reverse().filter((each) => {
    const hidden = each.tile.hiders.every((square) => covered.has(square));
    if (hidden || full(each)) covered.add(each.tile.square);
    return !hidden;
  }).reverse();
}

/**
 * How the paint moves, window by window and coarse to fine. Red and green hold its way and
 * pace; blue is at its middle where the paint stands still, above it where something other than
 * water runs, and below it on water, the lower the farther from the shore.
 */
const moving = import.meta.glob<string>('./motion/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
export const MOTION_WINDOWS = Object.entries(MOTION).map(([id, at]) => ({ key: `motion/${id}`, url: moving[`./motion/${id}.avif`], at, keeping: 'apart' as const, width: 1024 })).sort((a, b) => b.at[2] - a.at[2]);

/** What stands before water, mist and spray, outlined as finely as it is painted: white where it is solid. Only the places have one. */
const standing = import.meta.glob<string>('./fronts/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
export const FRONTS = Object.entries(MOTION).flatMap(([id, at]) => {
  const url = standing[`./fronts/${id}.avif`];
  return url ? [{ key: `fronts/${id}`, url, at, keeping: 'grey' as const, width: 2048 }] : [];
});

/** What was cut out of the painting to move by itself, place by place. */
const sheets = import.meta.glob<string>('./cutouts/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
export const SHEETS = Object.entries(CUTOUTS).map(([id, sheet]) => ({ key: `cutouts/${id}`, url: sheets[`./cutouts/${id}.avif`], keeping: 'exact' as const, ...sheet }));

/**
 * What the wonders wake with. `fire` is a map, but as soft as paint, so it is kept like that: red says how hot it burns at a spot, green how late the fire
 * that wakes in the heart gets there, and blue how freely it licks. `soul` is light on black, stretched out straight with its head at the right. Each with how many 亿里 it is wide.
 */
const waking = import.meta.glob<string>('./wonders/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
export const WONDER_PICTURES = Object.entries(WONDERS).map(([id, { ground: [west, , east], soul: { length } }]) => ({
  id,
  fire: { key: `wonders/${id}-fire`, url: waking[`./wonders/${id}-fire.avif`], keeping: 'packed', width: 4096, units: east - west },
  soul: { key: `wonders/${id}-soul`, url: waking[`./wonders/${id}-soul.avif`], keeping: 'exact', width: 4096, units: length },
} as const));

/** Where water, fire and mist may move, over the whole scroll, in the red, green and blue channels. */
export const EFFECTS_PICTURE: Picture = { key: 'effects', url: new URL('./effects.webp', import.meta.url).href, keeping: 'exact' };
/** The sea and the great lakes of the mortal world: how far the coast is, and how much surf runs up it. */
export const SEA_PICTURE: Picture = { key: 'sea', url: new URL('./sea.webp', import.meta.url).href, keeping: 'apart' };
/** 天机阁, which has no fixed place and drifts over the map. */
export const WANDERER_PICTURE = { key: 'wanderer', url: new URL('./wanderer.webp', import.meta.url).href, keeping: 'exact', width: 1024 } as const satisfies Picture;
