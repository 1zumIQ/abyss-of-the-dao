import { describe, expect, it } from 'vitest';
import { sayingsOf } from '../messages';
import { isDrawn, SAID, SAYS } from './legend';
import { SENSES } from './link';
import { ALPHABET, setLine, THICK } from './thread-type';

describe('what the login says', () => {
  it('is written in English with the letters drawn for it, but for the two names that stay Chinese', () => {
    const sayings = sayingsOf('en');
    expect(SAID.filter((said) => !isDrawn(sayings[said]))).toEqual(['motto', 'destination']);
  });

  it('leaves every word clear of the ring that is tied round it', () => {
    const sayings = sayingsOf('en');
    for (const { id, radius, swing, thick } of SENSES) {
      expect(setLine(sayings[id].toUpperCase()).long * SAYS[id].drawn / 2, id).toBeLessThan(radius * (1 - swing) - thick);
      expect(SAYS[id].size / 2, id).toBeLessThan(radius * (1 - swing) - thick);
    }
  });

  it('sets a line from its first stroke to its last, however wide its letters are', () => {
    const { letters, long } = setLine('TI');
    expect(letters.map(({ capital }) => capital)).toEqual(['T', 'I']);
    expect(letters[0].at).toBe(THICK);
    expect(letters[1].at).toBeGreaterThan(letters[0].at + ALPHABET.T.wide + 2 * THICK);
    expect(long).toBeCloseTo(letters[1].at + THICK);
  });
});
