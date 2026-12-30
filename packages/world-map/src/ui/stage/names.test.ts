import { describe, expect, it } from 'vitest';
import { LANDS, PLACES } from '@daoyuan/world-map/atlas';
import { changedBy } from '../art/lands';
import { createCamera, WORLD } from './camera';
import type { Layout } from './contract';
import { createNames } from './names';

const size = { width: 1600, height: 1000 };
const labels: Layout['labels'] = new Map([...LANDS.map(({ id }) => ({ id, width: 150, height: 47 })), ...PLACES.map(({ id }) => ({ id, width: 74, height: 25 }))].map(({ id, ...label }) => [id, label]));

/** The names on a stage that shows the mortal world, so many times as large, with characters at some locations. */
function setup({ living = [], chosen = [], closer = 1 }: { living?: string[]; chosen?: string[]; closer?: number } = {}) {
  const camera = createCamera(() => 1, () => changedBy([]));
  camera.resize(size);
  camera.flyTo(WORLD, 0);
  const names = createNames(camera);
  names.arrange({ overlays: { mini: false, tools: [], tale: null, chart: false }, labels });
  names.heed({ people: new Map(living.map((id) => [id, 1])), chosen: new Set(chosen) });
  if (closer !== 1) camera.zoom(closer, undefined, undefined, false);
  let now = 1000;
  const signs = () => {
    now += 1000;
    const signage = names.place({ now, clock: 0, movedAt: 0, painted: true, away: false });
    return new Map(signage.signs.map((sign) => [sign.id, { ...sign }]));
  };
  return { names, signs };
}

describe('createNames', () => {
  it('names only where somebody lives, places as lands', () => {
    const signs = setup({ living: ['kunlun', 'beiming'] }).signs();
    expect([...signs.values()].filter(({ present, named }) => present && named).map(({ id }) => id).sort()).toEqual(['beiming', 'kunlun']);
  });

  it.each(['wuse', 'ximo'])('names %s, where nobody lives, for as long as the reader points at it', (id) => {
    const { names, signs } = setup();
    const named = () => signs().get(id)?.named;
    expect(named()).toBe(false);
    names.point(id);
    expect(named()).toBe(true);
    names.point(null);
    expect(named()).toBe(false);
  });

  it('always names the chosen place', () => {
    expect(setup({ chosen: ['wuse'] }).signs().get('wuse')).toMatchObject({ named: true, chosen: true, open: true });
  });

  it('finds a place by its mark, by its name, and for a finger by a little less', () => {
    const { names, signs } = setup({ living: ['wuse'] });
    const { x = 0, y = 0, offset = 0 } = signs().get('wuse') ?? {};
    const beside = ([[0, 0], [offset, 0], [0, 13], [0, 60]] as const).map(([aside, down]) => [names.under([x + aside, y + down]), names.under([x + aside, y + down], true)]);
    expect(beside).toEqual([['wuse', 'wuse'], ['wuse', 'wuse'], [null, 'wuse'], [null, null]]);
  });

  it('finds the nearest of marks that stand close together', () => {
    const { names, signs } = setup();
    const all = signs();
    const [taiyang, xuehai] = [all.get('taiyang'), all.get('xuehai')];
    if (!taiyang || !xuehai || taiyang.covered || xuehai.covered) throw new Error('The places are not there');
    expect([names.under([taiyang.x, taiyang.y]), names.under([xuehai.x, xuehai.y])]).toEqual(['taiyang', 'xuehai']);
  });

  it('leaves the lands without names once the reader is close', () => {
    const lands = (closer: number) => {
      const signs = setup({ living: LANDS.map(({ id }) => id), closer }).signs();
      return LANDS.filter(({ id }) => signs.get(id)?.present).length;
    };
    expect(lands(1)).toBeGreaterThan(3);
    expect(lands(20)).toBe(0);
  });
});
