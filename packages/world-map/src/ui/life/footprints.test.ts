import { assert, expect, it } from 'vitest';
import { CLIFF, createWalk } from './footprints';

const [lip, north] = CLIFF;
const shore = lip + 80;
const sea = lip - 80;

it('requires one uninterrupted pause on the snow, even on a slow drag past the cliff', () => {
  const walk = createWalk();
  walk(shore, north, 2, 1, false);
  expect(walk(lip + 16, north, 2, 2, true)).toBeUndefined();
  expect(walk(lip + 16, north, 2, 1, false)?.since).toBeLessThan(0);
  expect(walk(lip + 16, north + 45, 2, 3, false)).toBeUndefined();
  expect(walk(sea, north, 2, 8, false)).toBeUndefined();
});

it('keeps walking unseen, then lets a narrow view take in both halves of the trail', () => {
  const walk = createWalk();
  expect(walk(shore, north, .6, 5, false)).toBeUndefined();
  const onLand = walk(shore, north, 2, 9, false);
  assert.isDefined(onLand);
  expect(onLand.beyond).toBe(0);
  const overWater = walk(sea, north, 2, 1, true);
  expect(overWater?.beyond).toBe(1);
  expect(overWater?.since).toBeCloseTo(onLand.since + 1);
  expect(walk(lip, north, 2, 1, true)?.beyond).toBe(1);
});

it('sweeps the trail away and cannot start another walk offshore', () => {
  const walk = createWalk();
  walk(shore, north, 2, 7, false);
  expect(walk(sea, north, 2, 8, false)?.gust).toBeGreaterThan(0);
  expect(walk(sea, north, 2, 3, false)).toBeUndefined();
  expect(walk(sea, north, 2, 8, false)).toBeUndefined();
  expect(walk(shore, north, 2, 9, false)?.beyond).toBe(0);
});
