import { describe, expect, it } from 'vitest';
import { landAt } from './bounds';

describe('landAt', () => {
  it.each([
    ['a mortal land inside its recorded extent', 3000, 0, 'qingmu'],
    ['the immortal domain painted there', 745, 9525, 'juntian'],
    ['open water', 1650, 0, null],
  ])('finds %s', (_, east, north, land) => {
    expect(landAt(east, north)).toBe(land);
  });
});
