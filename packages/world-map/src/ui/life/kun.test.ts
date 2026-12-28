import { expect, it } from 'vitest';
import { BREACH, leapAt, SOUND, watersAt } from './kun';

it('takes the Kun head first out of the eastern sea, over the snow and into the western sea', () => {
  const crossing = Array.from({ length: 48 }, (_, beat) => {
    const { at: [east, north], length, spine } = leapAt(beat / 4);
    return { east, nose: north + spine[1] * length, tail: north + spine[spine.length - 3] * length };
  });
  // The snow plain reaches 1750 either side of the meridian, and 4335 north.
  expect(crossing.some(({ east, nose, tail }) => east > 1750 && nose > BREACH[1] && tail < BREACH[1])).toBe(true);
  expect(crossing.some(({ east, nose, tail }) => Math.abs(east) < 1750 && Math.min(nose, tail) > 4335)).toBe(true);
  expect(crossing.some(({ east, nose, tail }) => east < -1750 && nose < SOUND[1] && tail > SOUND[1])).toBe(true);
});

it.each([[0, ['kun-breach', 'kun-dive']], [7, ['kun-breach', 'kun-dive']], [9, ['kun-dive']], [17.5, []]])('has %f seconds after the press the films of its sea that have not ended', (since, films) => {
  expect(watersAt(since).map(({ film }) => film)).toEqual(films);
});
