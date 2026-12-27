import { describe, expect, it } from 'vitest';
import { DISTANCES, LANDS, PLACES, WANDERER } from '@daoyuan/world-map/atlas';
import { PLACE_MOTES } from '../life/atmosphere';
import { holds } from './ground';
import { CITY_PICTURES, DRAGON_PICTURES, FINEST_LEVEL, KUN_PICTURES, KUN_REELS, MOTION_WINDOWS, SCROLL, TILE_UNITS, tileAt, tilesOver, unhidden, VEIN_PICTURES, WHOLE_LEVEL } from './index';
import { PRECINCTS } from './precincts';
import { depthIn, SITES, wandererAt } from './sites';
import { FILMS, sheetOf, WONDERS } from './wonders';

const [WEST, SOUTH, EAST, NORTH] = SCROLL;
/** 天机阁 has no place of its own; the scene draws it wherever it drifts. */
const placed = PLACES.filter(({ id }) => id !== WANDERER);
describe('the painting', () => {
  it('covers the whole scroll at its coarse levels', () => {
    for (let level = 0; level <= WHOLE_LEVEL; level += 1) {
      const units = TILE_UNITS / 2 ** level;
      for (let east = WEST + 1; east < EAST; east += units) {
        for (let north = SOUTH + 1; north < NORTH; north += units) expect(tileAt(level, east, north), `${level} at ${east}, ${north}`).toBeDefined();
      }
    }
  });

  it.each(placed)('paints $name at the closest level, with every coarser one under it', ({ id }) => {
    const [east, north] = SITES[id].view;
    // The void in the wall of heaven has no form to look at more closely.
    const finest = id === 'tianyuan' ? 4 : FINEST_LEVEL;
    for (let level = 0; level <= finest; level += 1) expect(tileAt(level, east, north), `level ${level}`).toBeDefined();
  });

  it('leaves out the tiles that finer ones hide, and none that shows through', () => {
    const [east, north] = SITES.shushan.view;
    const ground = [east - 40, north - 30, east + 40, north + 30] as const;
    const tiles = tilesOver(FINEST_LEVEL, ground).map((tile) => ({ tile }));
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
    expect(tileAt(WHOLE_LEVEL, WEST + 1, SOUTH + 1)?.bare).toBe(0);
    const units = TILE_UNITS / 2 ** FINEST_LEVEL;
    const [east, north] = SITES.wanbaolou.view;
    let last = east;
    while (tileAt(FINEST_LEVEL, last + units, north)) last += units;
    const [itself, eastward] = [1 << 4, 1 << 5];
    expect((tileAt(FINEST_LEVEL, last, north)?.bare ?? 0) & (itself | eastward)).toBe(eastward);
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

  it.each(Object.entries(WONDERS))('keeps the boundary of %s inside its painting and outside each place', (id, { line, body }) => {
    for (const spot of line) {
      expect(holds(body, spot), `${id} at ${spot.join()}`).toBe(true);
      for (const [place, precinct] of Object.entries(PRECINCTS)) expect(depthIn(precinct, spot), `${id} in ${place}`).toBeLessThan(0);
    }
  });

  it('keeps fire on the bones of the dragon', () => {
    const { line, fire, glow, eye, ridges } = WONDERS.dragon;
    for (const ground of [fire, glow]) expect(holds(ground, eye)).toBe(true);
    expect(tileAt(FINEST_LEVEL - 1, ...eye)).toBeDefined();
    for (const ridge of ridges) {
      for (const [east, north] of ridge) expect(depthIn(line, [east, north]), `fire at ${east}, ${north}`).toBeGreaterThan(-20);
      // Flames that stood on a line that turns back would stand in each other.
      const ways = ridge.slice(1).map(([east], joint) => Math.sign(east - ridge[joint][0]));
      expect(new Set(ways).size, `at ${ridge[0].join()}`).toBe(1);
    }
  });

  it('has every sheet and film the wonders wake with', () => {
    for (const sheets of [DRAGON_PICTURES, KUN_PICTURES, CITY_PICTURES, VEIN_PICTURES]) {
      for (const { key, url } of Object.values(sheets)) expect(url, key).toBeDefined();
    }
    for (const { url, codec } of Object.values(KUN_REELS).flat()) expect(url, codec).toBeDefined();
  });

  it.each(Object.entries(FILMS))('plays the fire of the %s from a sheet that holds all its frames and can be packed at every size', (_, film) => {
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

  it('has a picture for every window of the motion map, the widest first', () => {
    expect(MOTION_WINDOWS.length).toBeGreaterThan(0);
    for (const [index, { key, url, at: [, , half] }] of MOTION_WINDOWS.entries()) {
      expect(url, key).toBeDefined();
      expect(half).toBeLessThanOrEqual(MOTION_WINDOWS[index - 1]?.at[2] ?? Infinity);
    }
  });

  it('keeps 天机阁 inside the wall of heaven', () => {
    for (let seconds = 0; seconds < 9000; seconds += 30) {
      const [east, north] = wandererAt(seconds);
      expect(Math.hypot(east - 740, north + 122)).toBeLessThan(5100);
    }
  });
});
