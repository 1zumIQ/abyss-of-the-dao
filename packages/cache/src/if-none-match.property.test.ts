import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { matchesIfNoneMatch } from '@daoyuan/cache/if-none-match';

const opaqueArb = fc.stringMatching(/^[!#-~]{0,32}$/u);

describe('RFC 9110 weak ETag If-None-Match comparison', () => {
  it('proves weak-indicator invariance, wildcard matching, and strict rejection of any malformed list element', () => {
    fc.assert(
      fc.property(
        opaqueArb,
        fc.boolean(),
        fc.boolean(),
        fc.array(opaqueArb, { maxLength: 4 }),
        (opaque, weakHeader, weakCurrent, decoys) => {
          const current = `${weakCurrent ? 'W/' : ''}"${opaque}"`;
          const matchingTag = `${weakHeader ? 'W/' : ''}"${opaque}"`;
          const otherTags = decoys.filter((d) => d !== opaque).map((d) => `"${d}"`);

          // Weak comparison ignores W/ on either side.
          expect(matchesIfNoneMatch(matchingTag, current)).toBe(true);
          expect(matchesIfNoneMatch([...otherTags, matchingTag].join(', '), current)).toBe(true);
          expect(matchesIfNoneMatch('*', current)).toBe(true);
          expect(matchesIfNoneMatch('  * \t ', current)).toBe(true);

          // Without the matching tag, must return false.
          if (otherTags.length > 0) {
            expect(matchesIfNoneMatch(otherTags.join(', '), current)).toBe(false);
          }

          // Any malformed element anywhere in the header invalidates the entire match.
          expect(matchesIfNoneMatch(`${matchingTag}, w/"${opaque}"`, current)).toBe(false);
          expect(matchesIfNoneMatch(`${matchingTag},`, current)).toBe(false);
          expect(matchesIfNoneMatch(`${matchingTag}, unquoted`, current)).toBe(false);
          expect(matchesIfNoneMatch(`${matchingTag}, "broken`, current)).toBe(false);
          expect(matchesIfNoneMatch(matchingTag, 'unquoted-current')).toBe(false);
        },
      ),
      { numRuns: 200, seed: 20261246 },
    );
  });
});
