import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { checkWorkshopRegionalIngress } from './regional-ingress';

function request(path: string, country: string | undefined, method = 'GET'): Request {
  return Object.assign(new Request(`https://preview.daoyuan.mayuworld.com${path}`, { method }), { cf: { country } });
}

const GUARDED = [
  ['embed', 'opening-presets'],
  ['configurations'],
] as const;

/** Percent-encodes some characters of a segment, in either hex case. */
const spelledSegmentArb = (segment: string) => fc.array(fc.tuple(fc.boolean(), fc.boolean()), {
  minLength: segment.length,
  maxLength: segment.length,
}).map((choices) => [...segment].map((character, index) => {
  const [encode, upper] = choices[index]!;
  if (!encode) return character;
  const hex = character.charCodeAt(0).toString(16).padStart(2, '0');
  return `%${upper ? hex.toUpperCase() : hex}`;
}).join(''));

const separatorArb = fc.constantFrom('/', '/', '//', '///');

/** Spellings of one guarded Workshop page that the regional check must treat as that page. */
const aliasArb = fc.tuple(
  fc.constantFrom(...GUARDED),
  fc.constantFrom(null, 'en', 'zh'),
  fc.constantFrom('', '/', '//'),
).chain(([segments, locale, trailing]) => fc.tuple(
  fc.constant(segments),
  fc.tuple(
    spelledSegmentArb('workshop'),
    ...(locale === null ? [] : [spelledSegmentArb(locale)]),
    ...segments.map(spelledSegmentArb),
  ),
  fc.array(separatorArb, { minLength: segments.length + 2, maxLength: segments.length + 2 }),
  fc.constant(trailing),
)).map(([segments, spelled, separators, trailing]) => ({
  configurations: segments.length === 1,
  path: `${spelled.map((segment, index) => `${separators[index]}${segment}`).join('')}${trailing}`,
}));

const chinaArb = fc.constantFrom('CN', 'cn', 'Cn', 'cN');

describe('Workshop regional ingress', () => {
  it('denies every spelling of a guarded page from mainland China, whatever the slashes, encoding or locale prefix', () => {
    fc.assert(
      fc.property(aliasArb, chinaArb, fc.constantFrom('GET', 'HEAD'), fc.boolean(), ({ configurations, path }, country, method, tavern) => {
        const response = checkWorkshopRegionalIngress(request(`${path}${tavern ? '?tavernSurface=1' : ''}`, country, method));

        expect(response, path).not.toBeNull();
        expect(response!.status).toBe(configurations && !tavern ? 302 : 403);
        expect(response!.headers.get('cache-control')).toBe('no-store');
      }),
      { numRuns: 300, seed: 20261232 },
    );
  });

  it('answers nothing for any other country or for a page below a guarded one, and never throws on any path', () => {
    fc.assert(
      fc.property(
        aliasArb,
        fc.oneof(fc.constantFrom(undefined, '', 'US', 'HK', 'TW', 'CNX', ' CN'), fc.string({ maxLength: 3 })),
        fc.stringMatching(/^[A-Za-z0-9%._~-]{1,6}$/u),
        fc.string({ maxLength: 24 }),
        ({ path }, country, child, noise) => {
          if (country?.toUpperCase() !== 'CN') {
            expect(checkWorkshopRegionalIngress(request(path, country))).toBeNull();
          }
          const below = `${path.replace(/\/+$/u, '')}/${child}`;
          let decodedChild: string | null;
          try {
            decodedChild = decodeURIComponent(child);
          } catch {
            decodedChild = null;
          }
          if (decodedChild !== null && decodedChild !== '' && !/^[./]+$/u.test(decodedChild)) {
            expect(checkWorkshopRegionalIngress(request(below, 'CN')), below).toBeNull();
          }
          expect(() => checkWorkshopRegionalIngress(request(`/workshop/${encodeURI(noise)}`, 'CN'))).not.toThrow();
        },
      ),
      { numRuns: 300, seed: 20261233 },
    );
  });
});
