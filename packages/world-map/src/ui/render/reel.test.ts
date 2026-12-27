import { describe, expect, it } from 'vitest';
import { filmed, lengthAt, SAYS } from '../../../testing/films';
import { reelOf } from './reel';

describe('reelOf', () => {
  it.each([['av01', 'av1C'], ['hvc1', 'hvcC']])('finds every picture of a film of the kind %s, and what its decoder has to know', (entry, says) => {
    const { file } = filmed({ entry, says });
    const reel = reelOf(file);
    expect([...reel?.description ?? []]).toEqual(SAYS);
    const pictures = reel?.shots.map(({ from, to, whole }) => ({ bytes: [...file.subarray(from, to)], whole }));
    expect(pictures).toEqual(Array.from({ length: 17 }, (_, index) => ({ bytes: Array.from({ length: lengthAt(index) }, () => index), whole: index === 0 })));
  });

  it('knows when each of them shows, whatever the order in which they are decoded', () => {
    const numbers = reelOf(filmed({ count: 8 }).file)?.shots.map(({ number }) => number);
    expect(numbers).toEqual([0, 2, 1, 4, 3, 6, 5, 7]);
  });

  it('counts them where the clock of the file cannot tell a thirtieth of a second', () => {
    const numbers = reelOf(filmed({ count: 192, ticks: 1000, lasts: (index) => Math.round(((index + 1) * 1000) / 30) - Math.round((index * 1000) / 30) }).file)?.shots.map(({ number }) => number);
    expect([...numbers ?? []].sort((a, b) => a - b)).toEqual(Array.from({ length: 192 }, (_, index) => index));
    expect(numbers?.at(-1)).toBe(191);
  });

  it('is known before any of the pictures has come, and not before all is there that is said of them', () => {
    const { file, pictures } = filmed();
    expect(reelOf(file, pictures - 12)).toBeUndefined();
    expect(reelOf(file, pictures)?.shots).toHaveLength(17);
  });

  it('says what is missing in a file that is no film', () => {
    expect(() => reelOf(filmed({ without: 'stsd' }).file)).toThrow(/stsd/);
  });
});
