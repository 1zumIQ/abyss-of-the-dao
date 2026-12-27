import type { Extent } from '@daoyuan/world-map/atlas';
import { CUTOUTS } from './cutouts';
import { MOTION } from './motion';
import { CITY_SHEET, FILMS, sheetOf, type WATERS } from './wonders';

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
/** A picture with a `width` can be requested smaller. */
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

/** Only a tile with a finer level in this view needs to know which squares might cover it. */
type SeenTile = Tile & Readonly<{ hiders?: readonly number[] }>;

/** The tiles that show on a piece of ground, from the coarsest to a `finest` level and each level from the north-west on. */
export function tilesOver(finest: number, ground: Extent): SeenTile[] {
  const [west, south, east, north] = ground;
  const seen: SeenTile[] = [];
  for (let level = 0; level <= finest; level++) {
    for (const square of squaresOver(level, ground)) {
      const tile = TILES.get(square);
      if (!tile) continue;
      if (level === finest) seen.push(tile);
      else {
        const hiders = squaresOver(level + 1, [
          Math.max(west, tile.west), Math.max(south, tile.north - tile.units),
          Math.min(east, tile.west + tile.units), Math.min(north, tile.north),
        ]);
        seen.push({ ...tile, hiders });
      }
    }
  }
  return seen;
}

/** Leaves out of a view's tiles, coarse to fine, those that finer ones hide. `full` tells which of them cover all of their square. */
export function unhidden<Shown extends Readonly<{ tile: SeenTile }>>(shown: readonly Shown[], full: (each: Shown) => boolean): Shown[] {
  const covered = new Set<number>();
  const visible: Shown[] = [];
  for (let i = shown.length - 1; i >= 0; i--) {
    const each = shown[i];
    const hidden = each.tile.hiders?.every((square) => covered.has(square));
    if (hidden || full(each)) covered.add(each.tile.square);
    if (!hidden) visible.push(each);
  }
  return visible.reverse();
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

/** Pictures of the wonders, loaded separately from the tiles. */
const waking = import.meta.glob<string>('./wonders/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
const wonderSheet = (name: string, keeping: Keeping) => ({ key: `wonders/${name}`, url: waking[`./wonders/${name}.avif`], keeping });
export const VEIN_PICTURES = {
  hint: wonderSheet('veins-hint', 'apart'),
  /** Red holds the broken seams, green the scattered light and blue the time along each ridge. */
  light: wonderSheet('veins', 'apart'),
  /** The nine rock faces nearest the gates, cut out of the middle half of the same ground. */
  stone: wonderSheet('veins-stone', 'exact'),
} as const;
/** How many pixels a sheet of the dragon is wide, and how many 亿里 it covers with them. */
const wakesWith = (name: string, keeping: Keeping, width: number, units: number) => ({ ...wonderSheet(name, keeping), width, units });
export const DRAGON_PICTURES = {
  glow: wakesWith('dragon-glow', 'exact', 1536, 234), eye: wakesWith('dragon-eye', 'packed', sheetOf(FILMS.eyes).width, 1600),
  embers: wakesWith('dragon-embers', 'packed', 4096, 2260), flames: wakesWith('dragon-flames', 'packed', sheetOf(FILMS.bones).width, 1440),
} as const;

export const CITY_PICTURES = {
  ruins: { ...wonderSheet('city-ruins', 'exact'), width: CITY_SHEET.width },
  time: wonderSheet('city-time', 'exact'),
  city: wonderSheet('city', 'exact'),
} as const;

/** At rest only the small map is needed. Red holds its submerged shadow and green the few glints that reach the surface. */
export const KUN_PICTURES = {
  deep: { ...wonderSheet('kun-deep', 'exact'), width: 768 },
  body: { ...wonderSheet('kun', 'exact'), width: 2048 },
} as const satisfies Readonly<Record<string, Picture>>;

const reels = import.meta.glob<string>('./wonders/*.{webm,mkv}', { eager: true, import: 'default', query: '?url&no-inline' });
/** A film in one of the ways it can be packed. A browser plays the first that it can read. */
export type Reel = Readonly<{ url: string; codec: string }>;
const reelsOf = (name: string): readonly Reel[] => [
  { url: reels[`./wonders/${name}.webm`], codec: 'av01.0.12M.08' },
  // Safari reads the first only where the graphics card does.
  { url: reels[`./wonders/${name}.mkv`], codec: 'hvc1.1.6.L150.B0' },
];
export const KUN_REELS = { breach: reelsOf('kun-breach'), dive: reelsOf('kun-dive') } as const satisfies Record<keyof typeof WATERS, readonly Reel[]>;

/** Where water, fire and mist may move, over the whole scroll, in the red, green and blue channels. */
export const EFFECTS_PICTURE: Picture = { key: 'effects', url: new URL('./effects.webp', import.meta.url).href, keeping: 'exact' };
/** The sea and the great lakes of the mortal world: how far the coast is, and how much surf runs up it. */
export const SEA_PICTURE: Picture = { key: 'sea', url: new URL('./sea.webp', import.meta.url).href, keeping: 'apart' };
/** 天机阁, which has no fixed place and drifts over the map. */
export const WANDERER_PICTURE = { key: 'wanderer', url: new URL('./wanderer.webp', import.meta.url).href, keeping: 'exact', width: 1024 } as const satisfies Picture;
