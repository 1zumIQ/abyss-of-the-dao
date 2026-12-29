import { WANDERER } from '@daoyuan/world-map/atlas';
import { describe, expect, it } from 'vitest';
import { changedBy } from '../art/lands';
import { markOf } from '../art/sites';
import { landAt, paintedAt, targetAt } from './bounds';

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

describe('targetAt', () => {
  const [untouched, changed] = [changedBy([]), changedBy(['deer', 'army'])];
  it.each([
    ['the little lake over the eye of the deer', 4843, 1101, 'deer', null],
    ['its chin in the sea', 5480, 1640, null, 'deer'],
    ['the eye of the dragon', 838, -3496, 'dragon', 'dragon'],
    ['the ribs behind it', -10, -3240, null, null],
    ['the sand under its jaw', 760, -3560, null, null],
    ['the sag in the long western strand of the web', 3790, -1406, 'web', 'web'],
    ['the eye of the Kun offshore', 2213, 3983, 'kun', 'kun'],
    ['the glacier over the host', -770, 1550, 'army', 'army'],
    ['the cork off the south shore of Penglai', 5639, -113, 'bottle', 'bottle'],
    ['the tip of the turning feather below the steps of Xuanming', 815.25, 10_781.5, 'feather', 'feather'],
    ['the same stream at the foot of the steps', 809, 10_791, null, null],
    ['the brush tip beyond the south-eastern wall', 6513, -3087, 'desk', 'desk'],
    ['the inkstone next to the scroll', 6368, -3059, null, null],
    ['the sun inside the glacier', -1632, 3085, 'sunset', 'sunset'],
    ['the water reflecting the sun', -1632, 3024, null, null],
    ['the forest far from all', 3000, 0, null, null],
  ])('finds %s where the land lies so', (_, east, north, before, after) => {
    expect([untouched, changed].map((lies) => targetAt([east, north], NEAR, null, lies))).toEqual([before, after]);
  });

  it('goes by the land of each wonder alone', () => {
    expect(targetAt([5480, 1640], NEAR, null, changedBy(['army']))).toBeNull();
    expect(targetAt([5480, 1640], NEAR, null, changedBy(['deer']))).toBe('deer');
  });

  it('leaves what is too small to be meant to its land', () => {
    expect(targetAt([4843, 1101], 0.05, null, untouched)).toBeNull();
  });

  it('wakes the hundredth storey only at the close spire, leaving the eaves and the stars alone', () => {
    const press = (north: number, scale = 8) => targetAt([4.3, north], scale, 'xingchenta', untouched);
    expect(press(3386, 2)).toBeNull();
    expect(press(3371)).toBeNull();
    expect(press(3386)).toBe('hundred');
    expect(press(3394)).toBeNull();
  });

  it('lets a place in front of it win, except where that wakes it', () => {
    expect(targetAt([-10, -3240], NEAR, 'nanming', untouched)).toBeNull();
    expect(targetAt([-100, -250], NEAR, 'luoyang', untouched)).toBeNull();
    expect(targetAt([4.3, 3386], NEAR, 'xingchenta', untouched)).toBe('hundred');
  });
});
