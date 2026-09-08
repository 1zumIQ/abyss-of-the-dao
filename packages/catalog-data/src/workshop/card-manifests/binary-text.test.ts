import { describe, expect, it } from 'vitest';

import { compareCardSourceNamesBinary } from '@daoyuan/catalog-data/workshop-card-manifests/definition';

describe('CardManifest source-name binary order', () => {
  it('uses unsigned UTF-16 code units for astral characters', () => {
    const astral = '\u{10000}';
    const privateUseBmp = '\uE000';

    expect(compareCardSourceNamesBinary(astral, privateUseBmp)).toBeLessThan(0);
    expect(compareCardSourceNamesBinary(privateUseBmp, astral)).toBeGreaterThan(0);
    expect(compareCardSourceNamesBinary(astral, astral)).toBe(0);
    expect([privateUseBmp, astral].sort(compareCardSourceNamesBinary)).toEqual([
      astral,
      privateUseBmp,
    ]);
  });
});
