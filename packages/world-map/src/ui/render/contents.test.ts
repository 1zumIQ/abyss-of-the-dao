import { describe, expect, it } from 'vitest';
import { FINEST_LEVEL } from '../art/index';
import { SITES } from '../art/sites';
import { contentsOf, picturesIn } from './contents';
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

  it('loads nothing but the painting where nothing moves', () => {
    const contents = contentsOf(near, true);
    expect(picturesIn(contents)).toEqual(contents.tiles);
  });
});
