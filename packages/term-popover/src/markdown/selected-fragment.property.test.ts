import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { normalizeSelectedFragment } from './selected-fragment';

const fragmentArb = fc.string({ unit: fc.constantFrom('\n', '\r\n', '\r', ' ', '\t', '😀', '雪', 'a'), maxLength: 80 });

describe('selected fragment normalization', () => {
  it('is idempotent, trimmed per line and never blank', () => {
    fc.assert(
      fc.property(fc.oneof(fragmentArb, fragmentArb.map((part) => part.repeat(30))), (fragment) => {
        const normalized = normalizeSelectedFragment(fragment);
        expect(normalizeSelectedFragment(normalized)).toBe(normalized);
        for (const line of normalized ? normalized.split('\n') : []) {
          expect(line).not.toBe('');
          expect(line.trim()).toBe(line);
        }
      }),
      { numRuns: 200, seed: 20261220 },
    );
  });
});
