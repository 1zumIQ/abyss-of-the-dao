import type { Extent } from '@daoyuan/world-map/atlas';
import { CUTOUTS } from './cutouts';
import { CHANGED_MOTION, MOTION } from './motion';
import { FILMED, LANDS, STANDS_ON, type Land, type Scene } from './deer';
import { FILMS, sheetOf } from './wonders';

/**
 * The painting: one zoom pyramid that holds both realms. Level z has 0.08 * 2^z
 * pixels per 亿里, in tiles named level-column-row and counted from the mortal
 * world's north-west corner. Each covers a square of 1024 px and shows a little of
 * the ground beyond it. The immortal realm lies north of the mortal one, in
 * negative rows. Levels 0 to 3 cover everything; finer ones cover the ground that
 * was painted closer, so the files present say how far each spot can be enlarged.
 */
const painted = import.meta.glob<string>('./tiles/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
/** The tiles that the beast under 东极青木域 has changed for good. Everything else looks as before. */
const repainted = import.meta.glob<string>('./changed/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });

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

/** The tiles of some files, by their squares. Later files take the place of earlier ones. */
function tilesOf(...files: readonly Readonly<Record<string, string>>[]): ReadonlyMap<number, Tile> {
  const squares = [...new Map(files.flatMap((paths) => Object.entries(paths)).map(([path, url]) => {
    const [level, column, row] = /(\d+)-(\d+)-(-?\d+)\.avif$/.exec(path)?.slice(1).map(Number) ?? [];
    const square = squareAt(level, column, row);
    return [square, { square, path, url, level, column, row }];
  })).values()];
  const known = new Set(squares.map(({ square }) => square));
  return new Map(squares.map(({ square, path, url, level, column, row }) => {
    const side = 2 ** level;
    let bare = 0;
    for (let beside = 0; beside < 9; beside += 1) {
      const [i, j] = [column + (beside % 3) - 1, row + Math.floor(beside / 3) - 1];
      if (i >= 0 && i < side && j >= -side / 2 && j < side && !known.has(squareAt(level, i, j))) bare |= 1 << beside;
    }
    const units = TILE_UNITS / side;
    const beyond = (units * TILE_OVERLAP) / TILE_PIXELS;
    return [square, { key: path, url, keeping: 'packed', square, level, west: ORIGIN.west + column * units - beyond, north: ORIGIN.north - row * units + beyond, units: units + 2 * beyond, bare }];
  }));
}
/** Every tile there is. */
const TILES: Readonly<Record<Land, ReadonlyMap<number, Tile>>> = { untouched: tilesOf(painted), changed: tilesOf(painted, repainted) };

/** The tile that a level paints a spot with. */
export function tileAt(level: number, east: number, north: number, land: Land = 'untouched'): Tile | undefined {
  const units = TILE_UNITS / 2 ** level;
  return TILES[land].get(squareAt(level, Math.floor((east - ORIGIN.west) / units), Math.floor((ORIGIN.north - north) / units)));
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
export function tilesOver(finest: number, ground: Extent, land: Land = 'untouched'): SeenTile[] {
  const [west, south, east, north] = ground;
  return Array.from({ length: finest + 1 }, (_, level) => squaresOver(level, ground)).flat().flatMap((square) => {
    const tile = TILES[land].get(square);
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
const moving = import.meta.glob<string>(['./motion/*.avif', './changed/motion/*.avif'], { eager: true, import: 'default', query: '?url&no-inline' });
/** What a land has in each of its windows. Where the beast has changed it the picture is another. */
const inWindowsOf = (land: Land, kind: 'motion' | 'fronts', files: Readonly<Record<string, string | undefined>>) => (
  Object.entries(land === 'changed' ? { ...MOTION, ...CHANGED_MOTION } : MOTION).flatMap(([id, at]) => {
    const key = `./${land === 'changed' && id in CHANGED_MOTION ? 'changed/' : ''}${kind}/${id}.avif`;
    const url = files[key];
    return url ? [{ key, url, at }] : [];
  })
);
const windowsOf = (land: Land) => inWindowsOf(land, 'motion', moving).map((window) => ({ ...window, keeping: 'apart' as const, width: 1024 })).sort((a, b) => b.at[2] - a.at[2]);
export const MOTION_WINDOWS = { untouched: windowsOf('untouched'), changed: windowsOf('changed') } as const satisfies Readonly<Record<Land, unknown>>;

/** What stands before water, mist and spray, outlined as finely as it is painted: white where it is solid. Only the places have one, and the trees of the beast where it has lain down. */
const standing = import.meta.glob<string>(['./fronts/*.avif', './changed/fronts/*.avif'], { eager: true, import: 'default', query: '?url&no-inline' });
const frontsOf = (land: Land) => inWindowsOf(land, 'fronts', standing).map((window) => ({ ...window, keeping: 'grey' as const, width: 2048 }));
export const FRONTS = { untouched: frontsOf('untouched'), changed: frontsOf('changed') } as const satisfies Readonly<Record<Land, unknown>>;

/** What was cut out of the painting to move by itself, place by place. */
const sheets = import.meta.glob<string>('./cutouts/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
export const SHEETS = Object.entries(CUTOUTS).map(([id, sheet]) => ({ key: `cutouts/${id}`, url: sheets[`./cutouts/${id}.avif`], keeping: 'exact' as const, ...sheet }));

/** What the wonders wake with. */
const waking = import.meta.glob<string>('./wonders/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
const wakesWith = (name: string, keeping: Keeping, width: number, units: number) => ({ key: `wonders/${name}`, url: waking[`./wonders/${name}.avif`], keeping, width, units });
/** What the dragon wakes with: the light in its eyes and in its bones, and the fires that were worked out for both. Each with how many pixels it is wide, and how many 亿里 it covers with them. */
export const DRAGON_PICTURES = {
  glow: wakesWith('dragon-glow', 'exact', 1536, 234), eye: wakesWith('dragon-eye', 'packed', sheetOf(FILMS.eyes).width, 1600),
  embers: wakesWith('dragon-embers', 'packed', 4096, 2260), flames: wakesWith('dragon-flames', 'packed', sheetOf(FILMS.bones).width, 1440),
} as const;

/**
 * What the beast under 东极青木域 rises with: the land whose coast has broken and whose lake has run dry, the one it sleeps on but without it, both over all of `LANDS`, and the beast as it stands. `times` says in
 * red, green and blue when each spot of the new land shows while it rises for the first time, lies down, and rises again: the brighter the later.
 */
const landwide = LANDS[2] - LANDS[0];
export const BEAST_PICTURES = {
  open: wakesWith('deer-open', 'packed', 2560, landwide), asleep: wakesWith('deer-asleep', 'packed', 2560, landwide),
  standing: wakesWith('deer-standing', 'exact', 2688, STANDS_ON[2] - STANDS_ON[0]),
  times: { key: 'wonders/deer-times', url: new URL('./wonders/deer-times.webp', import.meta.url).href, keeping: 'exact', width: 600, units: landwide },
} as const satisfies Readonly<Record<string, Picture & Readonly<{ width: number; units: number }>>>;

/** A film as one kind of browser can decode it. Its pictures hold the colours and, beside them, how much of everything there is. */
export type FilmFile = Readonly<{ url: string; codec: string; width: number; height: number }>;
const filmed = import.meta.glob<string>('./wonders/*.mp4', { eager: true, import: 'default', query: '?url&no-inline' });
const filmOf = (name: string, codec: string, width: number, height: number): FilmFile => ({ url: filmed[`./wonders/deer-${name}.mp4`], codec, width, height });
/** The files of a scene, for a canvas that shows it large or small. Every browser that decodes films knows the first kind, but for those that leave this to a graphics card too old for it. */
export const filmsOf = (scene: Scene, size: 'large' | 'small'): readonly FilmFile[] => [
  size === 'large' ? filmOf(scene, 'av01.0.12M.08', 3840, 1640) : filmOf(`${scene}-small`, 'av01.0.08M.08', 1920, 820),
  filmOf(`${scene}-hevc`, 'hvc1.1.6.L150.90', 3840, 1640),
];
/** Pixels across the canvas from which on a film is shown large, on a screen that has one of them to a CSS pixel. */
export const FILM_LARGE_FROM = 1100;
/** How wide the ground is that a film shows. */
export const FILM_UNITS = FILMED[2] - FILMED[0];

/** Where water, fire and mist may move, over the whole scroll, in the red, green and blue channels. */
export const EFFECTS_PICTURE: Picture = { key: 'effects', url: new URL('./effects.webp', import.meta.url).href, keeping: 'exact' };
/** The sea and the great lakes of the mortal world: how far the coast is, and how much surf runs up it. */
export const SEA_PICTURE: Picture = { key: 'sea', url: new URL('./sea.webp', import.meta.url).href, keeping: 'apart' };
/** 天机阁, which has no fixed place and drifts over the map. */
export const WANDERER_PICTURE = { key: 'wanderer', url: new URL('./wanderer.webp', import.meta.url).href, keeping: 'exact', width: 1024 } as const satisfies Picture;
