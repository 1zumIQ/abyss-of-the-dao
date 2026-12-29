import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { bedAt } from './beds';
import { CUTOUTS } from './cutouts';
import type { Window } from './ground';
import { changedBy, changesLand, onceForAll, type Changed, type ChangeId } from './lands';
import { CHANGED_MOTION, MAP_PIXELS, MOTION, OUTLINE_PIXELS } from './motion';
import { FINEST_LEVEL, ORIGIN, scaleOf, TILE_OVERLAP, TILE_PIXELS, TILE_UNITS, WHOLE_LEVEL } from './scroll';
import { WANDERER_SIZE } from './sites';

/**
 * The painting: one zoom pyramid that holds both realms. Level z has 0.08 * 2^z
 * pixels per 亿里, in tiles named level-column-row and counted from the mortal
 * world's north-west corner. Each covers a square of 1024 px and shows a little of
 * the ground beyond it. The immortal realm lies north of the mortal one, in
 * negative rows. Levels 0 to 3 cover everything; finer ones cover the ground that
 * was painted closer, so the files present say how far each spot can be enlarged.
 */
const painted = import.meta.glob<string>('./tiles/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
/** Replacement tiles for the open map. What one of them has changed lies in `changed/<id>`, and what several have changed together in `changed/<id>-<id>`. */
const repainted = import.meta.glob<string>('./changed/*/tiles/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
const replacements = Object.keys(repainted).map((path) => ({ path, ids: path.split('/')[2].split('-') }))
  .sort((a, b) => a.ids.length - b.ids.length);

/**
 * How a picture lies on the graphics card, where it can in much less memory: `packed` as a painting without anything transparent,
 * in which nobody sees a colour that is a step or two off; with its colours `apart`, for a map in which each is a number of its
 * own, that would show when it is enlarged; or `grey`, its red alone. `exact` keeps it as it is.
 */
export type Keeping = 'exact' | 'packed' | 'apart' | 'grey';
/** A picture with a `width` can be requested smaller. `tall` is how many times as high as wide it is, where that is far from a square. */
export type Picture = Readonly<{ key: string; url: string; keeping: Keeping; width?: number; tall?: number }>;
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

type TileIndex = Readonly<{ squares: ReadonlyMap<number, string | Tile>; get(square: number): Tile | undefined }>;
const positionOf = (path: string) => /(\d+)-(\d+)-(-?\d+)\.avif$/.exec(path)!.slice(1).map(Number);

/** Which squares the edge mask considers, in the same order as its bits. */
function neighbours(level: number, column: number, row: number, visit: (square: number, bit: number) => void) {
  if (level <= WHOLE_LEVEL) return;
  const side = 2 ** level;
  for (let bit = 0; bit < 9; bit++) {
    const x = column + (bit % 3) - 1;
    const y = row + Math.floor(bit / 3) - 1;
    if (x >= 0 && x < side && y >= -side / 2 && y < side) visit(squareAt(level, x, y), bit);
  }
}

/** Index paths once. Only squares a view reaches need their geometry and edge masks. */
const tilesOn = onceForAll((changed): TileIndex => {
  const base = changed.size ? tilesOn(changedBy([])) : undefined;
  const paths = base ? replacements.filter(({ ids }) => ids.every((id) => changesLand(id) && changed.has(id))).map(({ path }) => path) : Object.keys(painted);
  const squares = new Map<number, string | Tile>();
  for (const path of paths) {
    const [level, column, row] = positionOf(path);
    const square = squareAt(level, column, row);
    squares.set(square, path);
    if (!base || base.squares.has(square)) continue;
    // A new square also fills a gap in its neighbours' masks. Recalculate those on this land alone.
    neighbours(level, column, row, (adjacent) => {
      const near = base.squares.get(adjacent);
      if (near && !squares.has(adjacent)) squares.set(adjacent, typeof near === 'string' ? near : near.key);
    });
  }

  return {
    squares,
    get(square) {
      const key = squares.get(square);
      if (typeof key !== 'string') return key ?? base?.get(square);
      const [level, column, row] = positionOf(key);
      let bare = 0;
      neighbours(level, column, row, (other, bit) => {
        if (!squares.has(other) && !base?.squares.has(other)) bare |= 1 << bit;
      });
      const units = TILE_UNITS / 2 ** level;
      const beyond = (units * TILE_OVERLAP) / TILE_PIXELS;
      const tile: Tile = { key, url: painted[key] ?? repainted[key], keeping: 'packed', square, level, west: ORIGIN.west + column * units - beyond, north: ORIGIN.north - row * units + beyond, units: units + 2 * beyond, bare };
      squares.set(square, tile);
      return tile;
    },
  };
});

/** The tile that a level paints a spot with. */
export function tileAt(changed: Changed, level: number, east: number, north: number): Tile | undefined {
  const units = TILE_UNITS / 2 ** level;
  return tilesOn(changed).get(squareAt(level, Math.floor((east - ORIGIN.west) / units), Math.floor((ORIGIN.north - north) / units)));
}

/** The finest level painted at a spot, where these wonders have changed their land. */
function levelAt(changed: Changed, [east, north]: Point): number {
  let level = FINEST_LEVEL;
  while (level > WHOLE_LEVEL && !tileAt(changed, level, east, north)) level -= 1;
  return level;
}
/** How much farther than its painted pixels a spot may be enlarged. */
const OVERZOOM = 1.7;
/** The most pixels of the canvas to an 亿里 with which a spot is seen, whether a reader comes close or a wonder takes the camera. A wonder may bring a painting of its `own` that has so many. */
export const closestAt = (changed: Changed, spot: Point, own = 0): number => Math.max(scaleOf(levelAt(changed, spot)), bedAt(spot), own) * OVERZOOM;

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
export function tilesOver(finest: number, ground: Extent, changed: Changed): SeenTile[] {
  const [west, south, east, north] = ground;
  const tiles = tilesOn(changed);
  const seen: SeenTile[] = [];
  for (let level = 0; level <= finest; level++) {
    for (const square of squaresOver(level, ground)) {
      const tile = tiles.get(square);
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
const moving = import.meta.glob<string>(['./motion/*.avif', './changed/*/motion/*.avif'], { eager: true, import: 'default', query: '?url&no-inline' });
/** Each window and the wonder, if any, whose replacement land it belongs to. */
function inWindowsOf(changed: Changed, kind: 'motion' | 'fronts', files: Readonly<Record<string, string | undefined>>) {
  const windows = new Map(Object.entries(MOTION).map(([id, at]): [string, Readonly<{ at: Window; of?: ChangeId }>] => [id, { at }]));
  for (const of of changed) for (const [id, at] of Object.entries(CHANGED_MOTION[of])) windows.set(id, { at, of });
  return [...windows].flatMap(([id, { at, of }]) => {
    const key = `./${of ? `changed/${of}/` : ''}${kind}/${id}.avif`;
    const url = files[key];
    return url ? [{ key, url, at, ...(of && { of }) }] : [];
  });
}
export const motionOn = onceForAll((changed) => inWindowsOf(changed, 'motion', moving).map((window) => ({ ...window, keeping: 'apart' as const, width: MAP_PIXELS })).sort((a, b) => b.at[2] - a.at[2]));

/** What stands before water, mist and spray, outlined as finely as it is painted: white where it is solid. Only the places have one, and the trees of the deer where it has lain down. */
const standing = import.meta.glob<string>(['./fronts/*.avif', './changed/*/fronts/*.avif'], { eager: true, import: 'default', query: '?url&no-inline' });
export const frontsOn = onceForAll((changed) => inWindowsOf(changed, 'fronts', standing).map((window) => ({ ...window, keeping: 'grey' as const, width: OUTLINE_PIXELS })));

/** What was cut out of the painting to move by itself, place by place. */
const sheets = import.meta.glob<string>('./cutouts/*.avif', { eager: true, import: 'default', query: '?url&no-inline' });
export const SHEETS = Object.entries(CUTOUTS).map(([id, sheet]) => ({ key: `cutouts/${id}`, url: sheets[`./cutouts/${id}.avif`], keeping: 'exact' as const, ...sheet }));

/** Where water, fire and mist may move, over the whole scroll, in the red, green and blue channels. */
export const EFFECTS_PICTURE: Picture = { key: 'effects', url: new URL('./effects.webp', import.meta.url).href, keeping: 'exact' };
/** The sea and the great lakes of the mortal world: how far the coast is, and how much surf runs up it. */
export const SEA_PICTURE: Picture = { key: 'sea', url: new URL('./sea.webp', import.meta.url).href, keeping: 'apart' };
/** 天机阁, which has no fixed place and drifts over the map. */
export const WANDERER_PICTURE = { key: 'wanderer', url: new URL('./wanderer.webp', import.meta.url).href, keeping: 'exact', width: WANDERER_SIZE[0] } as const satisfies Picture;
