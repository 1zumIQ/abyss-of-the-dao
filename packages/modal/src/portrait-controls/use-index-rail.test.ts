import { describe, expect, it } from 'vitest';

import { resolveRailStart } from './use-index-rail';

const COUNT = 24;
const cases = Array.from({ length: 12 }, (_, index) => index + 1).flatMap((visible) => (
  Array.from({ length: COUNT }, (_, active) => (
    // Whole and half steps: a wheel can leave the rail between two numbers.
    Array.from({ length: 2 * COUNT }, (_, half) => ({ visible, active, start: half / 2 }))
  )).flat()
));

describe('resolveRailStart', () => {
  it('shows the active number, with its neighbours when there is room, for every position', () => {
    const hidden = cases.filter(({ visible, active, start }) => {
      const next = resolveRailStart({ start, visible, active });
      const wanted = visible >= 3 ? [active - 1, active, active + 1] : [active];
      return wanted.some((number) => number < next || number + 1 > next + visible);
    });
    expect(hidden).toEqual([]);
  });

  it('rests on a whole number whenever it moves, and moves only when it must, for every position', () => {
    const wrong = cases.filter(({ visible, active, start }) => {
      const next = resolveRailStart({ start, visible, active });
      const reach = visible >= 3 ? 1 : 0;
      const alreadyShown = active - reach >= start && active + reach + 1 <= start + visible;
      return alreadyShown ? next !== start : !Number.isInteger(next);
    });
    expect(wrong).toEqual([]);
  });
});
