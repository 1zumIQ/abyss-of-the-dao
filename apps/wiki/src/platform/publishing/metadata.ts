import type { Locale } from '@daoyuan/i18n/core';
import { openGraphLocale } from '@daoyuan/i18n/routing';

export const WIKI_SITE_NAME = "DaoYuan WIKI";

export function formatWikiTitle(...parts: string[]): string {
  return [...parts, WIKI_SITE_NAME].join(' - ');
}

/** The Open Graph fields every Wiki document carries in `locale`. */
export function wikiOpenGraphSite(locale: Locale) {
  return { siteName: WIKI_SITE_NAME, ...openGraphLocale(locale) };
}
