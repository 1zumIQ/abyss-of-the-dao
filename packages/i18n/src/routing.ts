import { DEFAULT_LOCALE, localeFromLanguageTag, parseLocale, SUPPORTED_LOCALES, type Locale } from '@daoyuan/i18n/core';

import { readLocaleCookie } from './cookie';

export type LocaleBasePath = '' | '/workshop';

function insideBasePath(pathname: string, basePath: LocaleBasePath): boolean {
  return !basePath || pathname === basePath || pathname.startsWith(`${basePath}/`);
}

/** The locale an explicit URL prefix names, such as `zh` in `/zh/v54` or `/workshop/zh`. */
export function pathnameLocale(pathname: string, basePath: LocaleBasePath = ''): Locale | null {
  if (!insideBasePath(pathname, basePath)) return null;
  return parseLocale(pathname.slice(basePath.length).split('/')[1]);
}

/** SSR can see the internal route; navigation UI always interprets the public path. */
export function publicPathname(pathname: string, basePath: LocaleBasePath = ''): string {
  const locale = pathnameLocale(pathname, basePath);
  return locale ? `${basePath}${pathname.slice(basePath.length + locale.length + 1)}` || '/' : pathname;
}

/**
 * The address of a page in `locale`. English, the default, keeps the unprefixed
 * path; every other locale carries its prefix after the base path, so the URL
 * alone renders that language for crawlers and link previews.
 */
export function localizedPathname(pathname: string, locale: Locale, basePath: LocaleBasePath = ''): string {
  const unprefixed = publicPathname(pathname, basePath);
  // A value outside the supported set (an untyped caller) never becomes a prefix.
  if (locale === DEFAULT_LOCALE || parseLocale(locale) === null || !insideBasePath(unprefixed, basePath)) {
    return unprefixed;
  }
  const rest = unprefixed.slice(basePath.length);
  return `${basePath}/${locale}${rest === '/' ? '' : rest}`;
}

/**
 * An internal page link in `locale`, whichever app of the site serves the page:
 * a path under `/workshop` takes its prefix after it. A link to another site,
 * an in-page anchor or a non-HTTP address is returned as it is.
 */
export function localizedHref(href: string, locale: Locale): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const pathname = href.split(/[?#]/u, 1)[0]!;
  const basePath = insideBasePath(pathname, '/workshop') ? '/workshop' : '';
  return `${localizedPathname(pathname, locale, basePath)}${href.slice(pathname.length)}`;
}

/** Open Graph `og:locale` values (`language_TERRITORY`) for each supported locale. */
export const OPEN_GRAPH_LOCALES = { en: 'en_US', zh: 'zh_CN' } as const satisfies Record<Locale, string>;

/**
 * Canonical and `hreflang` alternates for one page: the page names its own
 * locale's address as canonical and lists every locale, with English as
 * `x-default`. Next metadata resolves these paths against `metadataBase`.
 */
export function localeAlternates(pathname: string, locale: Locale, basePath: LocaleBasePath = '') {
  const languages = Object.fromEntries(
    SUPPORTED_LOCALES.map((supported) => [supported, localizedPathname(pathname, supported, basePath)]),
  ) as Record<Locale, string>;
  return {
    canonical: languages[locale],
    languages: { ...languages, 'x-default': languages[DEFAULT_LOCALE] },
  };
}

/**
 * One indexable page's sitemap entries: one per language address, each naming
 * all of them (English as `x-default`) as `hreflang` alternates, so a crawler
 * finds the Chinese page and pairs it with its English original.
 */
export function localizedSitemapEntries<const Fields extends object>(
  origin: string,
  pathname: string,
  fields: Fields,
  basePath: LocaleBasePath = '',
) {
  const { languages: paths } = localeAlternates(pathname, DEFAULT_LOCALE, basePath);
  const languages = Object.fromEntries(
    Object.entries(paths).map(([language, path]) => [language, `${origin}${path}`]),
  ) as Record<keyof typeof paths, string>;
  return SUPPORTED_LOCALES.map((locale) => ({ url: languages[locale], ...fields, alternates: { languages } }));
}

/** `og:locale` and `og:locale:alternate` for a page rendered in `locale`. */
export function openGraphLocale(locale: Locale) {
  return {
    locale: OPEN_GRAPH_LOCALES[locale],
    alternateLocale: SUPPORTED_LOCALES.filter((supported) => supported !== locale)
      .map((supported) => OPEN_GRAPH_LOCALES[supported]),
  };
}

/** The supported language an `Accept-Language` header prefers most, by quality then order. */
function acceptedLocale(header: string | null): Locale | null {
  const ranges = (header ?? '').split(',').flatMap((part, order) => {
    const [range = '', ...parameters] = part.trim().split(';');
    const quality = parameters.map((parameter) => /^\s*q=([0-9.]+)\s*$/iu.exec(parameter)?.[1]).find(Boolean);
    const weight = quality === undefined ? 1 : Number(quality);
    const locale = localeFromLanguageTag(range.trim());
    return locale !== null && Number.isFinite(weight) && weight > 0 ? [{ locale, weight, order }] : [];
  });
  ranges.sort((left, right) => right.weight - left.weight || left.order - right.order);
  return ranges[0]?.locale ?? null;
}

/** The visitor's language without the URL: saved preference, then `Accept-Language`, then English. */
export function preferredLocale(request: Pick<Request, 'headers'>): Locale {
  return readLocaleCookie(request.headers.get('cookie'))
    ?? acceptedLocale(request.headers.get('accept-language'))
    ?? DEFAULT_LOCALE;
}

/**
 * The locale a request renders in, by the rule of the locale middleware for
 * documents: an explicit URL prefix, then the visitor's preference. For
 * responses answered outside the framework render.
 */
export function requestLocale(request: Pick<Request, 'url' | 'headers'>, basePath: LocaleBasePath = ''): Locale {
  return pathnameLocale(new URL(request.url).pathname, basePath) ?? preferredLocale(request);
}
