import { DISTANCES, LANDS, PLACES, WANDERER } from '@daoyuan/world-map/atlas';
import { describe, expect, it } from 'vitest';
import { PLACE_MOTES } from '../life/atmosphere';
import { BARED } from './army';
import { BREATHES, DEER, EYES, FILMED, LANDS as BEAST_LANDS, SCENES, STANDS_ON, SWELLS } from './deer';
import { DRAGON, FIRES, sheetOf } from './dragon';
import { TARGET_IDS, TARGETS, type Target } from './encounters';
import { FILMS, FRAMES_A_SECOND, SHEETS, type FilmId } from './films';
import { EXPLOSION } from './explosion';
import { around, holds } from './ground';
import { motionOn, tileAt, tilesOver, unhidden, type Picture } from './index';
import { TILT } from './kun';
import { changedBy, type ChangeId } from './lands';
import { CHANGED_MOTION, MOTION } from './motion';
import {
  ALCHEMY_PICTURES, APE_PICTURES, ARMY_PICTURES, BARGAIN_PICTURES, BOTTLE_PICTURES, CARP, CHEST_PICTURES, CITY_PICTURES, DEER_PICTURES,
  DESK_PICTURES, DRAGON_PICTURES, FALLS_ROCK, FEATHER_PICTURES, FOX_PICTURES, GOURD_PICTURES, HUNDRED_PICTURE, KUN_PICTURES,
  MARKET_PICTURES, MONK_PICTURES, PEAK_PICTURE, printsOf, RABBIT_PICTURE, SHED_PICTURES, SUNSET_PICTURES,
  TENTH_PICTURES, VEIN_PICTURES, WEB_PICTURES, WEDDING_PICTURE,
} from './pictures';
import { PRECINCTS } from './precincts';
import { FINEST_LEVEL, SCROLL, TILE_UNITS, WHOLE_LEVEL } from './scroll';
import { depthIn, SITES, wandererAt } from './sites';

const [WEST, SOUTH, EAST, NORTH] = SCROLL;
const untouched = changedBy([]);
/** 天机阁 has no place of its own; the scene draws it wherever it drifts. */
const placed = PLACES.filter(({ id }) => id !== WANDERER);
describe('the painting', () => {
  it('covers the whole scroll at its coarse levels', () => {
    for (let level = 0; level <= WHOLE_LEVEL; level += 1) {
      const units = TILE_UNITS / 2 ** level;
      for (let east = WEST + 1; east < EAST; east += units) {
        for (let north = SOUTH + 1; north < NORTH; north += units) expect(tileAt(untouched, level, east, north), `${level} at ${east}, ${north}`).toBeDefined();
      }
    }
  });

  it.each(placed)('paints $name at the closest level, with every coarser one under it', ({ id }) => {
    const [east, north] = SITES[id].view;
    // The void in the wall of heaven has no form to look at more closely.
    const finest = id === 'tianyuan' ? 4 : FINEST_LEVEL;
    for (let level = 0; level <= finest; level += 1) expect(tileAt(untouched, level, east, north), `level ${level}`).toBeDefined();
  });

  it('leaves out the tiles that finer ones hide, and none that shows through', () => {
    const [east, north] = SITES.shushan.view;
    const ground = [east - 40, north - 30, east + 40, north + 30] as const;
    const tiles = tilesOver(FINEST_LEVEL, ground, untouched).map((tile) => ({ tile }));
    const levels = (shown: typeof tiles) => [...new Set(shown.map(({ tile: { level } }) => level))];
    expect(levels(unhidden(tiles, () => true))).toEqual([FINEST_LEVEL]);
    // While the finest level fades in, all of the one below it shows.
    expect(levels(unhidden(tiles, ({ tile: { level } }) => level < FINEST_LEVEL))).toEqual([FINEST_LEVEL - 1, FINEST_LEVEL]);
    // Under a hole every coarser tile is asked, but only the next one shows.
    const missing = tiles.find(({ tile: { level } }) => level === FINEST_LEVEL);
    const holed = levels(unhidden(tiles.filter((each) => each !== missing), () => true));
    expect(holed).toContain(FINEST_LEVEL - 1);
    expect(holed).not.toContain(FINEST_LEVEL - 2);
  });

  it('tells a tile on which side its level stops', () => {
    // The coarse levels cover the whole scroll, and nothing is missing beyond its corner.
    expect(tileAt(untouched, WHOLE_LEVEL, WEST + 1, SOUTH + 1)?.bare).toBe(0);
    const units = TILE_UNITS / 2 ** FINEST_LEVEL;
    const [east, north] = SITES.wanbaolou.view;
    let last = east;
    while (tileAt(untouched, FINEST_LEVEL, last + units, north)) last += units;
    const [itself, eastward] = [1 << 4, 1 << 5];
    expect((tileAt(untouched, FINEST_LEVEL, last, north)?.bare ?? 0) & (itself | eastward)).toBe(eastward);
  });

  it('shows every place and immortal domain', () => {
    const immortal = LANDS.filter(({ plane }) => plane === 'immortal');
    expect(new Set(Object.keys(SITES))).toEqual(new Set([...placed, ...immortal].map(({ id }) => id)));
    expect(new Set(Object.keys(PLACE_MOTES))).toEqual(new Set(Object.keys(SITES)));
    expect(new Set(Object.keys(PRECINCTS))).toEqual(new Set(Object.keys(SITES)));
  });

  it('draws the line around each place round its painting, and none of them into another', () => {
    const lines = Object.entries(PRECINCTS).map(([id, line]) => ({ id, line, view: SITES[id].view }));
    for (const { id, line, view: [east, north, half] } of lines) {
      expect(depthIn(line, [east, north]), `the middle of ${id}`).toBeGreaterThan(0);
      for (const [x, y] of line) expect(Math.max(Math.abs(x - east), Math.abs(y - north)), id).toBeLessThan(half * 2);
    }
    // Two lines follow a border they share only as closely as they are drawn.
    const LOOSE = 2;
    for (const [index, { id, line }] of lines.entries()) {
      for (const other of lines.slice(index + 1)) {
        for (const spot of line) expect(depthIn(other.line, spot), `${id} in ${other.id}`).toBeLessThan(LOOSE);
        for (const spot of other.line) expect(depthIn(line, spot), `${other.id} in ${id}`).toBeLessThan(LOOSE);
      }
    }
  });

  it.each(TARGET_IDS.flatMap((id) => {
    const { changed, line }: Target = TARGETS[id];
    return [[id, line] as const, ...(changed ? [[`${id} on the land that it changed`, changed.line] as const] : [])];
  }))('lets the wonder %s answer nowhere in the painting of a place that does not wake it', (id, line) => {
    const { place: itself }: Target = TARGETS[id.split(' ')[0] as keyof typeof TARGETS];
    for (const spot of line) {
      for (const [place, precinct] of Object.entries(PRECINCTS)) if (place !== itself) expect(depthIn(precinct, spot), `${id} in ${place}`).toBeLessThan(0);
    }
  });

  it('keeps fire on the bones of the dragon', () => {
    const { line, fire, glow, body, eye, ridges } = DRAGON;
    for (const ground of [fire, glow]) expect(holds(ground, eye)).toBe(true);
    expect(depthIn(line, eye)).toBeGreaterThan(0);
    expect(tileAt(untouched, FINEST_LEVEL - 1, ...eye)).toBeDefined();
    for (const ridge of ridges) {
      for (const [east, north] of ridge) expect(holds(body, [east, north]), `fire at ${east}, ${north}`).toBe(true);
      // Flames that stood on a line that turns back would stand in each other.
      const ways = ridge.slice(1).map(([east], joint) => Math.sign(east - ridge[joint][0]));
      expect(new Set(ways).size, `at ${ridge[0].join()}`).toBe(1);
    }
  });

  it.each(['untouched', 'changed'] as const)('paints the eye of the deer and the ground that breathes over it closely on the %s land', (land) => {
    const { line, bounds } = land === 'changed' ? DEER.changed : DEER;
    const [east, north] = EYES[land].at;
    expect(tileAt(changedBy(land === 'changed' ? ['deer'] : []), FINEST_LEVEL - 1, east, north)).toBeDefined();
    expect(depthIn(line, EYES[land].at)).toBeGreaterThan(0);
    expect(holds(bounds, [BREATHES[land][0], BREATHES[land][1]])).toBe(true);
  });

  it.each([['deer', BEAST_LANDS], ['army', BARED], ['explosion', around([...EXPLOSION.impact, 2.2 * EXPLOSION.crater])]] as const)('changes the land over the %s only where that is shown while it moves, and on every level', (id, [west, south, east, north]) => {
    const [before, after] = [untouched, changedBy([id])].map((changed) => tilesOver(FINEST_LEVEL, SCROLL, changed));
    const known = new Set(before.map(({ key }) => key));
    const repainted = after.filter(({ key }) => !known.has(key));
    expect(new Set(repainted.map(({ level }) => level)).size).toBeGreaterThan(5);
    for (const { key, url, level, west: from, north: to, units } of repainted) {
      expect(url, key).toBeDefined();
      if (level > 4) expect(from + units > west && from < east && to > south && to - units < north, key).toBe(true);
    }
    // Where a tile was repainted there is no other left of the old land.
    expect(new Set(after.map(({ square }) => square)).size).toBe(after.length);
  });

  it('fills two gaps along the north edge of an unchanged tile only on the land left by the deer', () => {
    // The square below the new slopes has no replacement of its own. Its north-west neighbour stays bare.
    const edge = (changed: Parameters<typeof tileAt>[0]) => (tileAt(changed, 6, 4440, 2178)?.bare ?? -1) & 0b111;
    expect(edge(changedBy(['deer']))).toBe(0b001);
    expect(edge(untouched)).toBe(0b111);
  });

  it.each([['army', 'deer'], ['army', 'explosion'], ['deer', 'explosion'], ['army', 'deer', 'explosion']] as const)('has a tile that shows all that several wonders have changed, wherever more than one of them has: %s %s %s', (...all) => {
    const ids: readonly ChangeId[] = all;
    const squaresOf = (changed: Parameters<typeof tilesOver>[2]) => new Map(tilesOver(FINEST_LEVEL, SCROLL, changed).map(({ square, key }) => [square, key]));
    const [none, together, ...alone] = [untouched, changedBy(ids), ...ids.map((id) => changedBy([id]))].map(squaresOf);
    for (const [square, key] of together) {
      const by = ids.filter((_, index) => alone[index].get(square) !== none.get(square));
      if (by.length > 1) expect(key).toContain(`changed/${by.join('-')}/`);
      else expect(key).toBe((by.length ? alone[ids.indexOf(by[0])] : none).get(square));
    }
  });

  it.each(Object.entries({
    dragon: DRAGON_PICTURES, kun: KUN_PICTURES, city: CITY_PICTURES, monk: MONK_PICTURES,
    veins: VEIN_PICTURES, deer: DEER_PICTURES, army: ARMY_PICTURES, alchemy: ALCHEMY_PICTURES, moons: { CARP },
    web: WEB_PICTURES, tenth: TENTH_PICTURES, sunset: SUNSET_PICTURES, fox: FOX_PICTURES,
    rabbit: { RABBIT_PICTURE }, shed: SHED_PICTURES, market: MARKET_PICTURES, wedding: { WEDDING_PICTURE },
    falls: { FALLS_ROCK }, hundred: { HUNDRED_PICTURE }, bargain: BARGAIN_PICTURES, bottle: BOTTLE_PICTURES,
    feather: FEATHER_PICTURES, ape: APE_PICTURES, desk: DESK_PICTURES, peak: { PEAK_PICTURE }, chest: CHEST_PICTURES, gourd: GOURD_PICTURES,
  }))('has every picture that the %s shows, and can pack what is packed at every size it is loaded in', (_, pictures) => {
    for (const { key, url, width, keeping } of Object.values(pictures) as readonly Picture[]) {
      expect(url, key).toBeDefined();
      if (keeping === 'packed' && width !== undefined) expect((width / 4) % 4, key).toBe(0);
    }
  });

  it.each(Object.keys(FILMS) as FilmId[])('has the film %s in both of the ways in which browsers decode one, each laid out as its shader reads it', (film) => {
    const { area: [west, south, east, north], sheet } = FILMS[film];
    const ways = printsOf(film);
    expect(ways.map(([{ codec }]) => codec.split('.')[0])).toEqual(['av01', 'hvc1']);
    const [, , across, down] = SHEETS[sheet].colour;
    for (const { url, codec, width, height } of ways.flat()) {
      expect(url, codec).toBeDefined();
      expect((width * across) / (height * down)).toBeCloseTo((east - west) / (north - south), 1);
    }
  });

  it.each(Object.keys(SCENES) as (keyof typeof SCENES)[])('moves the ground under the deer forward in time in the scene %s, which is a whole number of pictures long', (scene) => {
    for (const { high, east } of SWELLS[scene]) for (const keys of [high, east]) expect(keys.every(([time], index) => time > (keys[index - 1]?.[0] ?? -1))).toBe(true);
    expect((SCENES[scene] * FRAMES_A_SECOND) % 1).toBeCloseTo(0);
  });

  it('shows the deer that stands within what was filmed of it', () => {
    for (const spot of [[STANDS_ON[0], STANDS_ON[1]], [STANDS_ON[2], STANDS_ON[3]], EYES.standing.at] as const) expect(holds(FILMED, spot), spot.join()).toBe(true);
  });

  it.each(Object.entries(FIRES))('plays the fire in the %s of the dragon from a sheet that holds all its frames and can be packed at every size', (_, film) => {
    const { columns, rows, catches, round } = film;
    expect(columns * rows).toBeGreaterThanOrEqual(catches + round);
    const { width, height, frames } = sheetOf(film);
    expect(height).toBeGreaterThan(frames);
    // Pictures are packed in squares of four pixels, and a view from afar loads an eighth.
    for (const side of [width, height]) expect((side / 8) % 4).toBe(0);
  });

  it('stands each place where the lore puts it, unless it is above, below or unrecorded', () => {
    for (const { id, at, height } of placed) {
      const { anchor, view: [east, north, half] } = SITES[id];
      if (anchor) expect(at === null || height !== undefined, id).toBe(true);
      const [x, y] = anchor ?? at ?? [NaN, NaN];
      expect(Math.max(Math.abs(x - east), Math.abs(y - north)), `${id} is in its own view`).toBeLessThan(half);
    }
  });

  it('draws 五行碎层 at its recorded distance, which has no bearing', () => {
    const statement = DISTANCES.find(({ from }) => from === 'suiceng');
    const [east, north] = SITES.suiceng.anchor ?? [0, 0];
    const capital = PLACES.find(({ id }) => id === statement?.to)?.at ?? [0, 0];
    expect(Math.hypot(east - capital[0], north - capital[1])).toBeCloseTo(statement?.distance ?? 0, 0);
  });

  it('tells anew how the land moves in every window that reaches over the crater, or the old mist would drift across it', () => {
    const [[east, north], thrown] = [EXPLOSION.impact, 1.5 * EXPLOSION.crater];
    const rim = Array.from({ length: 64 }, (_, index) => [east + thrown * Math.cos(index * Math.PI / 32), north + TILT * thrown * Math.sin(index * Math.PI / 32)] as const);
    const over = Object.entries(MOTION).filter(([, [x, y, half]]) => rim.some((spot) => Math.max(Math.abs(spot[0] - x), Math.abs(spot[1] - y)) < half));
    expect(Object.keys(CHANGED_MOTION.explosion)).toEqual(over.map(([id]) => id));
  });

  it.each([[], ['deer'], ['army'], ['explosion'], ['army', 'deer', 'explosion']] as const)('has a picture for every window of the motion map where these have changed their land, the widest first: %s %s %s', (...ids) => {
    const windows = motionOn(changedBy(ids));
    expect(windows).toHaveLength(Object.keys(Object.assign({}, MOTION, ...ids.map((id) => CHANGED_MOTION[id]))).length);
    for (const [index, { at: [, , half] }] of windows.entries()) expect(half).toBeLessThanOrEqual(windows[index - 1]?.at[2] ?? Infinity);
  });

  it('keeps 天机阁 inside the wall of heaven', () => {
    for (let seconds = 0; seconds < 9000; seconds += 30) {
      const [east, north] = wandererAt(seconds);
      expect(Math.hypot(east - 740, north + 122)).toBeLessThan(5100);
    }
  });
});
