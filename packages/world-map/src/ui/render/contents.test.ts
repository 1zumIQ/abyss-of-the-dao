import { describe, expect, it } from 'vitest';
import { FINEST_LEVEL, KUN_PICTURES } from '../art/index';
import { SITES } from '../art/sites';
import { contentsOf, kunIn, picturesIn, widthFor } from './contents';
import { lookAt } from './look';

const size = { width: 1200, height: 800, ratio: 1 };
const [east, north] = SITES.shushan.view;
const near = lookAt({ east, north, scale: 5 }, size);
const far = lookAt({ east: 740, north: -122, scale: 0.08 }, size);

describe('contentsOf', () => {
  it('needs finer tiles the closer a view is, and always the coarsest', () => {
    const levels = (look: typeof near) => [...new Set(contentsOf(look, false).tiles.map(({ level }) => level))];
    expect(levels(near)).toEqual(Array.from({ length: FINEST_LEVEL }, (_, level) => level));
    expect(levels(far)).toEqual([0]);
  });

  it('needs the maps and the cut-outs of a place only close to it', () => {
    const { windows, fronts, sheets } = contentsOf(near, false);
    expect([windows, fronts, sheets].map((list) => list.some(({ key }) => key.endsWith('/shushan')))).toEqual([true, true, true]);
    expect(contentsOf(far, false)).toMatchObject({ fronts: [], sheets: [] });
  });

  it('needs the fire of the dragon only where it lies, and no larger than it shows', () => {
    const burningIn = (at: readonly [east: number, north: number], scale: number) => {
      const contents = contentsOf(lookAt({ east: at[0], north: at[1], scale }, size), false);
      return { ...contents, all: [...contents.glow, ...contents.fires] };
    };
    expect(burningIn([east, north], 5).all).toEqual([]);
    const [distant, close] = [0.1, 2].map((scale) => burningIn([0, -3200], scale));
    expect(distant.all.length).toBeGreaterThan(0);
    for (const [index, { width = 0 }] of distant.all.entries()) expect(width).toBeLessThan(close.all[index].width ?? 0);
    // All but the glow in its eyes waits until a reader stirs it.
    expect(picturesIn(close)).toEqual(expect.arrayContaining([...close.glow]));
    for (const picture of close.fires) expect(picturesIn(close)).not.toContain(picture);
  });

  it('loads only the underwater hint at rest and leaves it out inland', () => {
    const coast = lookAt({ east: 2400, north: 4000, scale: 1 }, size);
    const urls = (look: typeof coast, still: boolean) => picturesIn(contentsOf(look, still)).map(({ url }) => url);
    expect(urls(coast, true)).toContain(KUN_PICTURES.deep.url);
    expect(urls(coast, false)).not.toContain(KUN_PICTURES.body.url);
    expect(urls(near, false)).not.toContain(KUN_PICTURES.deep.url);
  });

  it('asks for what the Kun leaps with as soon as a reader points at it, and lets each part go when it has shown', () => {
    const planned = (kun?: number) => {
      const { skin, films } = kunIn({ pointed: 'kun', awake: { kun } }, size) ?? { films: [] };
      return [skin?.key, ...films.map(({ key }) => key)];
    };
    const { key } = KUN_PICTURES.body;
    expect(planned()).toEqual([key, 'breach']);
    expect(planned(0)).toEqual([key, 'breach', 'dive']);
    expect(planned(9)).toEqual([key, 'dive']);
    expect(planned(14)).toEqual([undefined, 'dive']);
    expect(planned(17.5)).toEqual([undefined]);
    expect(kunIn({ pointed: null, awake: {} }, size)).toBeUndefined();
  });

  it('decodes a film with no more pixels than a canvas shows of it', () => {
    const widthOn = (canvas: typeof size) => kunIn({ pointed: 'kun', awake: {} }, canvas)?.films[0].width ?? NaN;
    const [large, small, phone] = [{ width: 2880, height: 1800, ratio: 2 }, { width: 800, height: 500, ratio: 1 }, { width: 1179, height: 2556, ratio: 3 }].map(widthOn);
    expect(small).toBeLessThan(large / 2);
    expect(phone).toBeLessThan(large);
  });

  it('loads nothing but the painting of what a flight passes by', () => {
    const contents = contentsOf(near, false);
    expect(contents.windows.length).toBeGreaterThan(0);
    expect(picturesIn(contents, true)).toEqual(contents.tiles);
  });

  it('loads nothing but the painting where nothing moves', () => {
    const contents = contentsOf(near, true);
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
