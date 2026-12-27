import { describe, expect, it } from 'vitest';
import { FINEST_LEVEL } from '../art/scroll';
import { SITES } from '../art/sites';
import { contentsOf, eitherOf, fitted, picturesIn, widthFor } from './contents';
import { lookAt } from './look';

const size = { width: 1200, height: 800, ratio: 1 };
const [east, north] = SITES.shushan.view;
const near = lookAt({ east, north, scale: 5 }, size);
const far = lookAt({ east: 740, north: -122, scale: 0.08 }, size);

describe('contentsOf', () => {
  it('needs finer tiles the closer a view is, and always the coarsest', () => {
    const levels = (look: typeof near) => [...new Set(contentsOf(look, false, 'untouched').tiles.map(({ level }) => level))];
    expect(levels(near)).toEqual(Array.from({ length: FINEST_LEVEL }, (_, level) => level));
    expect(levels(far)).toEqual([0]);
  });

  it('needs the maps and the cut-outs of a place only close to it', () => {
    const { windows, fronts, sheets } = contentsOf(near, false, 'untouched');
    expect([windows, fronts, sheets].map((list) => list.some(({ key }) => key.includes('/shushan')))).toEqual([true, true, true]);
    expect(contentsOf(far, false, 'untouched')).toMatchObject({ fronts: [], sheets: [] });
  });

  it('has the land over the deer as it lies, with the maps that belong to it', () => {
    const over = lookAt({ east: 4700, north: 1900, scale: 0.6 }, size);
    const [untouched, changed] = (['untouched', 'changed'] as const).map((land) => contentsOf(over, false, land));
    expect(changed.tiles.map(({ square }) => square)).toEqual(untouched.tiles.map(({ square }) => square));
    for (const list of ['tiles', 'windows'] as const) {
      const known = new Set(untouched[list].map(({ key }) => key));
      expect(changed[list].some(({ key }) => !known.has(key)), list).toBe(true);
      expect(changed[list].some(({ key }) => known.has(key)), list).toBe(list === 'tiles');
    }
    // Its trees stand before open water where it has lain down.
    expect([untouched, changed].map(({ fronts }) => fronts.map(({ key }) => key))).toEqual([[], ['./changed/fronts/deer-west.avif', './changed/fronts/deer-east.avif']]);
    const elsewhere = (['untouched', 'changed'] as const).map((land) => picturesIn(contentsOf(near, false, land)).map(({ key }) => key));
    expect(elsewhere[1].filter((key) => !elsewhere[0].includes(key)).every((key) => /wide|\/[0-3]-/.test(key))).toBe(true);
  });

  it('has all of either land while one takes the place of the other, the maps of the changed one over those that they replace', () => {
    const over = lookAt({ east: 4700, north: 1900, scale: 0.6 }, size);
    const [untouched, changed] = (['untouched', 'changed'] as const).map((land) => contentsOf(over, false, land));
    const either = eitherOf(untouched, changed);
    for (const list of ['tiles', 'windows', 'fronts'] as const) {
      const keys = either[list].map(({ key }) => key);
      expect(new Set(keys), list).toEqual(new Set([...untouched[list], ...changed[list]].map(({ key }) => key)));
      expect(keys, list).toHaveLength(new Set(keys).size);
    }
    const replaced = either.windows.filter(({ key }) => key.endsWith('/wide-e10.avif'));
    expect(replaced.map(({ changed: its = false }) => its)).toEqual([false, true]);
  });

  it('loads nothing but the painting where nothing moves', () => {
    const contents = contentsOf(near, true, 'untouched');
    expect(picturesIn(contents)).toEqual(contents.tiles);
  });
});

describe('widthFor', () => {
  it.each([1, 90, 255, 256, 700, 1024, 5000])('gives a picture drawn over %i pixels all that it can show there, and little more', (shown) => {
    const width = widthFor(1024, shown);
    expect(width).toBeGreaterThanOrEqual(Math.min(1024, shown));
    expect(width).toBeLessThanOrEqual(shown * 2);
  });
});

it.each([['from afar no smaller than it can be packed', 0.001, 3, 128], ['as large as it shows', 3, 3, 512], ['whole up close', 80, 3, 1024]])('loads a picture on the ground %s', (_, scale, halves, width) => {
  expect(fitted({ key: 'a', url: 'a', keeping: 'packed', width: 1024, units: 100 }, scale, halves)).toEqual({ key: 'a', url: 'a', keeping: 'packed', width });
});
