import type { Metadata } from 'next';
import type { Locale } from '@daoyuan/i18n/core';
import { localeAlternates, openGraphLocale } from '@daoyuan/i18n/routing';

export const WIKI_SITE_NAME = "Daoyuan WIKI";

export function formatWikiTitle(...parts: string[]): string {
  return [...parts, WIKI_SITE_NAME].join(' - ');
}

type AlternateTypes = NonNullable<Metadata['alternates']>['types'];

/** The Open Graph fields every Wiki document carries in `locale`. */
export function wikiOpenGraphSite(locale: Locale) {
  return { siteName: WIKI_SITE_NAME, ...openGraphLocale(locale) };
}

/**
 * The address metadata of an indexable Wiki page rendered in `locale`: its own
 * locale's URL as canonical, every locale as an `hreflang` alternate with
 * English as `x-default`, and the Open Graph site, locale and URL. A child
 * segment's `openGraph` replaces its parent's, so the site and locale are
 * repeated here. `pathname` is the public, unprefixed path.
 */
export function localizedPageMetadata(pathname: string, locale: Locale, types?: AlternateTypes) {
  const { canonical, languages } = localeAlternates(pathname, locale);
  return {
    alternates: { canonical, languages, ...(types ? { types } : {}) },
    openGraph: { ...wikiOpenGraphSite(locale), url: canonical },
  } satisfies Pick<Metadata, 'alternates' | 'openGraph'>;
}
