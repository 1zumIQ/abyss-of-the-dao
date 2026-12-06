import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { normalizeWorkshopBlobEtag, sameWorkshopBlobEtag } from './etag';

const rawEtagTokenArb = fc.stringMatching(/^[A-Za-z0-9._-]{1,64}$/u);

describe('Workshop blob ETag equivalence relation', () => {
  it('proves normalizeWorkshopBlobEtag is idempotent and sameWorkshopBlobEtag is an equivalence relation invariant to W/ and quotes', () => {
    const decorateArb = fc.tuple(
      fc.constantFrom('', '  '),
      fc.constantFrom('', 'W/'),
      fc.constantFrom('', '"'),
      rawEtagTokenArb,
      fc.constantFrom('', '  '),
    ).map(([lead, weak, quote, token, trail]) => `${lead}${weak}${quote}${token}${quote}${trail}`);

    fc.assert(
      fc.property(rawEtagTokenArb, decorateArb, decorateArb, (token, a, b) => {
        const strong = `"${token}"`;
        const weak = `W/"${token}"`;

        expect(normalizeWorkshopBlobEtag(normalizeWorkshopBlobEtag(a))).toBe(normalizeWorkshopBlobEtag(a));
        expect(sameWorkshopBlobEtag(token, strong)).toBe(true);
        expect(sameWorkshopBlobEtag(strong, weak)).toBe(true);
        expect(sameWorkshopBlobEtag(token, weak)).toBe(true);

        // Reflexivity & symmetry.
        expect(sameWorkshopBlobEtag(a, a)).toBe(true);
        expect(sameWorkshopBlobEtag(a, b)).toBe(sameWorkshopBlobEtag(b, a));
      }),
      { numRuns: 200, seed: 20261223 },
    );
  });
});
