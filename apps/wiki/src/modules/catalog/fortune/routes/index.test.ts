import { describe, expect, it } from 'vitest';
import { fortuneIndexPath } from './index';

describe('fortune routes', () => {
  it('builds the canonical fortune index path', () => {
    expect(fortuneIndexPath('v52')).toBe('/v52/fortunes');
  });
});
