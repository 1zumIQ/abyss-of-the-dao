import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  EMBED_THEMES,
  EMBED_THEME_QUERY_KEY,
  parseEmbedTheme,
  withEmbedThemeQuery,
} from './embed-theme';

const pathSegmentArb = fc.stringMatching(/^[a-z0-9_-]{1,16}$/u);

describe('Embed theme URL query preservation & allowlist enforcement', () => {
  it('preserves relative vs absolute form, existing query params, and hash fragments while updating theme', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.array(pathSegmentArb, { minLength: 1, maxLength: 3 }),
        pathSegmentArb,
        fc.constantFrom('', '#channel=abc', '#top'),
        fc.constantFrom(...EMBED_THEMES),
        (isAbsolute, segments, extraParam, hash, theme) => {
          const path = `/${segments.join('/')}`;
          const url = isAbsolute
            ? `https://daoyuan.mayuworld.com${path}?foo=${extraParam}${hash}`
            : `${path}?foo=${extraParam}${hash}`;

          const updated = withEmbedThemeQuery(url, theme);
          expect(updated.startsWith('https://')).toBe(isAbsolute);
          const parsed = new URL(updated, 'https://daoyuan.local');
          expect(parsed.searchParams.get(EMBED_THEME_QUERY_KEY)).toBe(theme);
          expect(parsed.searchParams.get('foo')).toBe(extraParam);
          expect(parsed.hash).toBe(hash);
          // Idempotent on second application.
          expect(withEmbedThemeQuery(updated, theme)).toBe(updated);
        },
      ),
      { numRuns: 150, seed: 20261237 },
    );
  });

  it('rejects any value outside the strict light/dark allowlist in parseEmbedTheme', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 20 }), (raw) => {
        const parsed = parseEmbedTheme(raw);
        if (raw === 'light' || raw === 'dark') {
          expect(parsed).toBe(raw);
        } else {
          expect(parsed).toBeUndefined();
        }
      }),
      { numRuns: 150, seed: 20261238 },
    );
  });
});
