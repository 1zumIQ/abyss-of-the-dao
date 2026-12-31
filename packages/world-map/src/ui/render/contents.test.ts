import { describe, expect, it } from 'vitest';
import { changedBy } from '../art/lands';
import { MAP_PIXELS, OUTLINE_PIXELS } from '../art/motion';
import { FINEST_LEVEL } from '../art/scroll';
import { SITES } from '../art/sites';
import { contentsOf, eitherOf, fitted, picturesIn, widthFor } from './contents';
import { lookAt } from './look';

const size = { width: 1200, height: 800, ratio: 1 };
const [east, north] = SITES.shushan.view;
const near = lookAt({ east, north, scale: 5 }, size);
const far = lookAt({ east: 740, north: -122, scale: 0.08 }, size);

const untouched = changedBy([]);
/** A view over the land of each wonder that changes it. */
const OVER = { deer: lookAt({ east: 4700, north: 1900, scale: 0.6 }, size), army: lookAt({ east: -770, north: 1550, scale: 1.4 }, size) };

describe('contentsOf', () => {
  it('needs finer tiles the closer a view is, and always the coarsest', () => {
    const levels = (look: typeof near) => [...new Set(contentsOf(look, false, untouched).tiles.map(({ level }) => level))];
    expect(levels(near)).toEqual(Array.from({ length: FINEST_LEVEL }, (_, level) => level));
    expect(levels(far)).toEqual([0]);
  });

  it('needs the maps and the cut-outs of a place only close to it', () => {
    const { windows, fronts, sheets } = contentsOf(near, false, untouched);
    expect([windows, fronts, sheets].map((list) => list.some(({ key }) => key.includes('/shushan')))).toEqual([true, true, true]);
    expect(contentsOf(far, false, untouched)).toMatchObject({ fronts: [], sheets: [] });
  });

  it('loads the smallest map that no pixel of which shows half as large again, and an outline as sharp as the paint, at every distance', () => {
    for (let scale = 0.2; scale < 20; scale *= 1.1) {
      const { windows, fronts } = contentsOf(lookAt({ east, north, scale }, { width: 2880, height: 1800, ratio: 2 }), false, untouched);
      // The maps are painted with half the pixels of the canvas.
      for (const { width, area: [, , across] } of windows) {
        const enlarged = across / 2 / width;
        expect(width === MAP_PIXELS || (enlarged < 1.5 && enlarged * 2 > 1.3), `${width} pixels over ${across / 2}`).toBe(true);
      }
      for (const { width, area: [, , across] } of fronts) expect(width === OUTLINE_PIXELS || width >= across, `${width} pixels over ${across}`).toBe(true);
    }
  });

  it.each(['deer', 'army'] as const)('has the land over the %s as it lies, with the maps that belong to it', (id) => {
    const [before, after] = [untouched, changedBy([id])].map((changed) => contentsOf(OVER[id], false, changed));
    // Where it is painted closer than before, tiles come to it, and none is ever missing.
    expect(after.tiles.map(({ square }) => square)).toEqual(expect.arrayContaining(before.tiles.map(({ square }) => square)));
    for (const list of ['tiles', 'windows'] as const) {
      const known = new Set(before[list].map(({ key }) => key));
      const own = after[list].filter(({ key }) => !known.has(key));
      expect(own.length, list).toBeGreaterThan(0);
      expect(own.every(({ key }) => key.startsWith(`./changed/${id}/`)), list).toBe(true);
    }
  });

  it('has an outline of the trees on the deer, which stand before open water where it has lain down', () => {
    const fronts = [untouched, changedBy(['deer'])].map((changed) => contentsOf(OVER.deer, false, changed).fronts.map(({ key }) => key));
    expect(fronts).toEqual([[], ['./changed/deer/fronts/deer-west.avif', './changed/deer/fronts/deer-east.avif']]);
  });

  it('shows far from a wonder nothing that it has changed but what lies on the coarsest tiles and the widest maps', () => {
    const known = new Set(picturesIn(contentsOf(near, false, untouched)).map(({ key }) => key));
    const own = picturesIn(contentsOf(near, false, changedBy(['deer', 'army']))).map(({ key }) => key).filter((key) => !known.has(key));
    expect(own.every((key) => /wide|\/[0-3]-/.test(key))).toBe(true);
  });

  it('has one tile for all that several wonders have changed on it', () => {
    const [coarsest] = contentsOf(far, false, changedBy(['deer', 'army'])).tiles;
    expect(coarsest.key).toBe('./changed/army-deer/tiles/0-0-0.avif');
    expect(contentsOf(far, false, changedBy(['deer'])).tiles[0].key).toBe('./changed/deer/tiles/0-0-0.avif');
  });

  it.each(['deer', 'army'] as const)('has all of either land while the %s puts one in the place of the other, its own maps over those that they replace', (id) => {
    const [before, after] = [untouched, changedBy([id])].map((changed) => contentsOf(OVER[id], false, changed));
    const either = eitherOf(before, after);
    for (const list of ['tiles', 'windows', 'fronts'] as const) {
      const keys = either[list].map(({ key }) => key);
      expect(new Set(keys), list).toEqual(new Set([...before[list], ...after[list]].map(({ key }) => key)));
      expect(keys, list).toHaveLength(new Set(keys).size);
    }
    const name = { deer: 'wide-e10', army: 'ground-g4' }[id];
    expect(either.windows.filter(({ key }) => key.endsWith(`/${name}.avif`)).map(({ of }) => of)).toEqual([undefined, id]);
  });

  it('loads nothing but the painting where nothing moves', () => {
    const contents = contentsOf(near, true, untouched);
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
