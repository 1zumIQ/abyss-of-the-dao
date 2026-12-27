import { describe, expect, it } from 'vitest';
import { WANDERER } from '@daoyuan/world-map/atlas';
import { markOf } from '../art/sites';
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
  it.each([
    ['the little lake over the eye of the beast', 4843, 1101, 'deer', null],
    ['its chin in the sea', 5480, 1640, null, 'deer'],
    ['the skull of the dragon', -10, -3240, 'dragon', 'dragon'],
    ['the forest far from both', 3000, 0, null, null],
  ])('finds %s where the land lies so', (_, east, north, untouched, changed) => {
    expect([wonderAt([east, north], NEAR, 'untouched'), wonderAt([east, north], NEAR, 'changed')]).toEqual([untouched, changed]);
  });

  it('leaves what is too small to be meant to its land', () => {
    expect(wonderAt([4843, 1101], 0.05, 'untouched')).toBeNull();
  });
});
