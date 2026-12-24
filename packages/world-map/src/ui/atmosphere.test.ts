import { describe, expect, it } from 'vitest';
import { LANDS, PLACES } from '@daoyuan/world-map/atlas';
import { LIVING, weatherAt } from './atmosphere';

const shapes = (east: number, north: number) => weatherAt(east, north).map(({ motes }) => motes.shape);

describe('LIVING', () => {
  it('names a land or a place for every layer', () => {
    const known = new Set([...LANDS, ...PLACES].map(({ id }) => id));
    expect(Object.keys(LIVING).filter((id) => !known.has(id))).toEqual([]);
  });
});

describe('weatherAt', () => {
  it('snows in the north, blows sand in the west and leaves the sea alone', () => {
    expect(shapes(0, 3000)).toEqual(['snow']);
    expect(shapes(-3000, 0)).toEqual(['sand']);
    expect(weatherAt(-5200, -4000)).toEqual([]);
  });

  it('thins out towards a border', () => {
    const [[inland], [border]] = [weatherAt(0, 0), weatherAt(1400, 0)];
    expect(inland.amount).toBe(1);
    expect(border.amount).toBeGreaterThan(0);
    expect(border.amount).toBeLessThan(0.5);
  });
});
