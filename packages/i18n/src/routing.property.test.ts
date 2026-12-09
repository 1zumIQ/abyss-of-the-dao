import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '@daoyuan/i18n/core';
import { serializeLocaleCookie } from './cookie';
import {
  localizedPathname,
  pathnameLocale,
  preferredLocale,
  publicPathname,
  type LocaleBasePath,
} from '@daoyuan/i18n/routing';

const BASE_PATHS: readonly LocaleBasePath[] = ['', '/workshop'];
const localeArb = fc.constantFrom(...SUPPORTED_LOCALES);

// Segments near the locale names and the base path, plus empty ones (`//`).
const segmentArb = fc.oneof(
  fc.constantFrom('', 'english', 'zh-CN', 'EN', 'Zh', 'workshop', 'workshops', 'v54', '%E6%9E%97', '林'),
  fc.stringMatching(/^[a-z0-9-]{1,6}$/u),
);
/**
 * A public pathname as a page sees it: the base path, then segments whose
 * first never names a locale (a public path has no locale prefix), or any
 * path outside the base. The framework redirects a trailing slash away
 * before a page renders, so only the root ends in one. (`/workshop/` itself
 * would switch to English as `/workshop`, the address it redirects to.)
 */
const publicPathArb = (basePath: LocaleBasePath) => fc.oneof(
  fc.array(segmentArb, { maxLength: 4 })
    .filter((segments) => !SUPPORTED_LOCALES.includes(segments[0] as Locale))
    .map((segments) => `${basePath}${segments.length === 0 ? (basePath ? '' : '/') : `/${segments.join('/')}`}`),
  fc.array(segmentArb, { minLength: 1, maxLength: 3 }).map((segments) => `/${segments.join('/')}`),
).filter((pathname) => pathname === '/' || !pathname.endsWith('/'));
const pageArb = fc.constantFrom(...BASE_PATHS).chain((basePath) => fc.record({
  basePath: fc.constant(basePath),
  pathname: publicPathArb(basePath),
}));

describe('locale prefixes', () => {
  it('reaches the same address of a page in a locale from its address in any locale', () => {
    fc.assert(
      fc.property(pageArb, localeArb, localeArb, ({ basePath, pathname }, from, to) => {
        const address = localizedPathname(pathname, from, basePath);
        expect(localizedPathname(address, to, basePath)).toBe(localizedPathname(pathname, to, basePath));
      }),
      { numRuns: 300, seed: 20261218 },
    );
  });

  it('names the locale it prefixes, and its public path is the same in every locale', () => {
    fc.assert(
      fc.property(pageArb, localeArb, ({ basePath, pathname }, locale) => {
        const address = localizedPathname(pathname, locale, basePath);
        const english = localizedPathname(pathname, DEFAULT_LOCALE, basePath);
        const insideBase = !basePath || pathname === basePath || pathname.startsWith(`${basePath}/`);

        expect(pathnameLocale(address, basePath)).toBe(locale === DEFAULT_LOCALE || !insideBase ? null : locale);
        expect(publicPathname(address, basePath)).toBe(publicPathname(english, basePath));
        expect(publicPathname(english, basePath)).toBe(english);
      }),
      { numRuns: 300, seed: 20261219 },
    );
  });
});

describe('preferred locale', () => {
  const tagArb = fc.oneof(
    fc.constantFrom('en', 'zh', 'EN', 'zh-CN', 'zh-Hant-TW', 'en-GB', 'fr', 'de-DE', '*', '', 'english', 'zhx'),
    fc.string({ maxLength: 6 }),
  );
  const qualityArb = fc.oneof(
    fc.constant(''),
    fc.constantFrom(';q=0', ';q=1', ';q=0.5', ';q=.8', ';q=1.0.0', ';q=', ';Q=0.3', '; q=0.9 ', ';q=-1', ';level=1'),
    fc.integer({ min: 0, max: 1000 }).map((value) => `;q=${value / 1000}`),
  );
  const headerArb = fc.oneof(
    fc.array(fc.tuple(tagArb, qualityArb).map(([tag, quality]) => `${tag}${quality}`), { maxLength: 5 })
      .map((ranges) => ranges.join(', ')),
    fc.string({ maxLength: 40 }),
  );
  const cookieArb = fc.oneof(
    fc.constant(null),
    fc.string({ maxLength: 30 }),
    fc.tuple(fc.constantFrom('daoyuan.locale', 'other', 'DAOYUAN.LOCALE'), fc.constantFrom('en', 'zh', 'fr', '%7A%68', '"zh"', ''))
      .map(([name, value]) => `a=1; ${name}=${value}; b=%`),
  );
  const request = (headers: Record<string, string | null>) => ({
    headers: new Headers(Object.entries(headers).filter((entry): entry is [string, string] => entry[1] !== null)),
  });

  it('always answers a supported locale and never throws, for any cookie and Accept-Language', () => {
    fc.assert(
      fc.property(cookieArb, fc.option(headerArb, { nil: null }), (cookie, acceptLanguage) => {
        const locale = preferredLocale(request({ cookie, 'accept-language': acceptLanguage }));
        expect(SUPPORTED_LOCALES).toContain(locale);
        // A locale other than the default comes from somewhere in the request.
        if (locale !== DEFAULT_LOCALE) {
          const unescaped = (cookie ?? '').replace(/%([0-9a-f]{2})/giu, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
          expect(`${unescaped} ${acceptLanguage ?? ''}`.toLowerCase()).toContain(locale);
        }
      }),
      { numRuns: 300, seed: 20261220 },
    );
  });

  it('lets a saved locale win over any Accept-Language', () => {
    fc.assert(
      fc.property(localeArb, fc.boolean(), headerArb, (saved, secure, acceptLanguage) => {
        const cookie = `theme=dark; ${serializeLocaleCookie(saved, secure).split(';')[0]}; other=1`;
        expect(preferredLocale(request({ cookie, 'accept-language': acceptLanguage }))).toBe(saved);
      }),
      { numRuns: 150, seed: 20261221 },
    );
  });

  it('keeps its answer when unsupported or zero-quality ranges join the header anywhere', () => {
    fc.assert(
      fc.property(
        headerArb,
        fc.array(fc.constantFrom('fr', 'de-DE;q=1', 'zh;q=0', 'en;q=0', 'ja;q=0.9', '*', 'x-klingon'), { maxLength: 3 }),
        fc.nat(),
        (header, extras, at) => {
          const ranges = header ? header.split(',') : [];
          const position = ranges.length === 0 ? 0 : at % (ranges.length + 1);
          const widened = [...ranges.slice(0, position), ...extras, ...ranges.slice(position)].join(',');
          expect(preferredLocale(request({ 'accept-language': widened })))
            .toBe(preferredLocale(request({ 'accept-language': header })));
        },
      ),
      { numRuns: 200, seed: 20261222 },
    );
  });

  it('does not depend on the order of ranges with distinct qualities', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer({ min: 1, max: 1000 }), { minLength: 1, maxLength: 4 }),
        fc.array(fc.constantFrom('en', 'zh-CN', 'ZH', 'en-US', 'fr', 'de'), { minLength: 4, maxLength: 4 }),
        (qualities, tags) => {
          const ranges = qualities.map((quality, index) => `${tags[index]};q=${quality / 1000}`);
          const answer = (list: string[]) => preferredLocale(request({ 'accept-language': list.join(', ') }));
          expect(answer([...ranges].reverse())).toBe(answer(ranges));
        },
      ),
      { numRuns: 200, seed: 20261223 },
    );
  });
});
