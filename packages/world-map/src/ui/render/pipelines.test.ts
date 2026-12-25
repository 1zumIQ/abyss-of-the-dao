import { describe, expect, it } from 'vitest';
import { placesOf } from './pipelines';

describe('placesOf', () => {
  it('lays numbers out as uniform blocks do', () => {
    const { places, length } = placesOf({ hue: 3, amount: 1, second: 3, spot: 2, level: 1, rings: { rows: 2 }, beam: 2 });
    expect(Object.fromEntries(places.map(({ name, from }) => [name, from]))).toEqual({ hue: 0, amount: 3, second: 4, spot: 8, level: 10, rings: 12, beam: 20 });
    expect(length).toBe(24);
  });
});
