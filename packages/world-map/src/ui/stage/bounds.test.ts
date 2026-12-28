import { describe, expect, it } from 'vitest';
import { WANDERER } from '@daoyuan/world-map/atlas';
import { markOf } from '../art/sites';
import { changedBy } from '../art/lands';
import { landAt, paintedAt, wonderAt } from './bounds';

const [CLOCK, NEAR, FAR] = [100, 4, 0.1];

describe('paintedAt', () => {
  it.each([
    ['the bell hall of 青玉宗, far from its mark', -430, -565, 'qingyinhu'],
    ['its lake', -470, -700, 'qingyinhu'],
    ['the city wall of 神都', -100, -250, 'luoyang'],
    ['the immortal domain painted there', 745, 9525, 'juntian'],
    ['the mountains between two sects', 120, -520, null],
    ['open water', 1650, 0, null],
  ])('finds %s', (_, east, north, id) => {
    expect(paintedAt([east, north], CLOCK, NEAR)).toBe(id);
  });

  it('finds 天机阁 as large as it is drawn, wherever it drifts', () => {
    const [east, north] = markOf(WANDERER, CLOCK) ?? [0, 0];
    expect(paintedAt([east + 100, north + 100], CLOCK, FAR)).toBe(WANDERER);
    expect(paintedAt([east + 100, north + 100], CLOCK, NEAR)).not.toBe(WANDERER);
    expect(paintedAt([east, north], CLOCK + 600, FAR)).not.toBe(WANDERER);
  });
});

describe('landAt', () => {
  it.each([
    ['a mortal land inside its recorded extent', 3000, 0, 'qingmu'],
    ['open water', 1650, 0, null],
    ['the immortal realm, which has no lands', 745, 9525, null],
  ])('finds %s', (_, east, north, land) => {
    expect(landAt([east, north])).toBe(land);
  });
});

describe('wonderAt', () => {
  const [untouched, changed] = [changedBy([]), changedBy(['deer', 'army'])];
  it.each([
    ['the little lake over the eye of the deer', 4843, 1101, 'deer', null],
    ['its chin in the sea', 5480, 1640, null, 'deer'],
    ['the ribs of the dragon', -10, -3240, 'dragon', 'dragon'],
    ['the eye of the Kun offshore', 2213, 3983, 'kun', 'kun'],
    ['the glacier over the host', -770, 1550, 'army', 'army'],
    ['the forest far from all', 3000, 0, null, null],
  ])('finds %s where the land lies so', (_, east, north, before, after) => {
    expect([untouched, changed].map((lies) => wonderAt([east, north], NEAR, null, lies))).toEqual([before, after]);
  });

  it('goes by the land of each wonder alone', () => {
    expect(wonderAt([5480, 1640], NEAR, null, changedBy(['army']))).toBeNull();
    expect(wonderAt([5480, 1640], NEAR, null, changedBy(['deer']))).toBe('deer');
  });

  it('leaves what is too small to be meant to its land', () => {
    expect(wonderAt([4843, 1101], 0.05, null, untouched)).toBeNull();
  });

  it('lets a place in front of it win, except where that wakes it', () => {
    expect(wonderAt([-10, -3240], NEAR, 'nanming', untouched)).toBeNull();
    expect(wonderAt([-100, -250], NEAR, 'luoyang', untouched)).toBe('veins');
  });
});
