import { describe, expect, it } from 'vitest';

import { wikiImageCache } from './provision';

describe('wikiImageCache', () => {
  it('rejects a non-canonical image URL before any request', () => {
    expect(() => wikiImageCache.options({ origin: 'http://example.com', imageUrl: 'http://example.com/x' })).toThrow();
  });
});
