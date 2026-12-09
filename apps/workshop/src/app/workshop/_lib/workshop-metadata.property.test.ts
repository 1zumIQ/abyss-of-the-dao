import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { workshopExactReleasePagePath, workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';

import { createWorkshopPageMetadata, resolveWorkshopPublicOrigin } from './workshop-metadata';

const ORIGIN = 'https://daoyuan.example';
const environment = { publicSiteOrigin: ORIGIN, runtimeEnvironment: 'production' };

const idArb = fc.string({ minLength: 1, maxLength: 16, unit: 'grapheme' });
const pagePathArb = fc.oneof(
  fc.constant('/workshop'),
  idArb.map(workshopPackagePagePath),
  fc.tuple(idArb, idArb).map(([packageId, version]) => workshopExactReleasePagePath(packageId, version)),
);

describe('Workshop page metadata addresses', () => {
  it('for every locale, names absolute string addresses on the public origin that keep the whole page path', () => {
    fc.assert(
      fc.property(pagePathArb, (pathname) => {
        for (const locale of SUPPORTED_LOCALES) {
          const metadata = createWorkshopPageMetadata(environment, pathname, locale, { title: 'Title' });
          const { canonical, languages } = metadata.alternates as { canonical: unknown; languages: Record<string, unknown> };

          expect(Object.keys(languages).sort()).toEqual([...SUPPORTED_LOCALES, 'x-default'].sort());
          expect(canonical).toBe(languages[locale]);
          expect(languages['x-default']).toBe(languages.en);
          expect((metadata.openGraph as { url?: unknown }).url).toBe(canonical);
          for (const [language, address] of Object.entries(languages)) {
            expect(typeof address, language).toBe('string');
            const url = new URL(address as string);
            expect(url.origin).toBe(ORIGIN);
            expect(url.search + url.hash).toBe('');
            const localePrefix = language === 'zh' ? '/zh' : '';
            expect(url.pathname).toBe(`/workshop${localePrefix}${pathname.slice('/workshop'.length)}`);
          }
          expect(languages.zh).not.toBe(languages.en);
        }
      }),
      { numRuns: 200, seed: 20261234 },
    );
  });

  it('accepts a public origin only when the value is exactly an HTTPS origin without credentials', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.webUrl({ withQueryParameters: true, withFragments: true }),
          fc.webUrl().map((url) => new URL(url).origin),
          fc.string({ maxLength: 40 }),
          fc.constantFrom(`${ORIGIN}/`, ` ${ORIGIN}`, 'https://user:pass@daoyuan.example', 'http://daoyuan.example', 'HTTPS://DAOYUAN.EXAMPLE'),
        ),
        (value) => {
          const origin = resolveWorkshopPublicOrigin(value);
          if (origin === undefined) return;
          expect(origin.protocol).toBe('https:');
          expect(origin.origin).toBe(value);
          expect(origin.href).toBe(`${value}/`);
          expect(origin.username + origin.password).toBe('');
        },
      ),
      { numRuns: 200, seed: 20261235 },
    );
  });
});
