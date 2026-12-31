import 'server-only';

import type { Locale } from '@daoyuan/i18n/core';
import { requestLocale, type LocaleBasePath } from '@daoyuan/i18n/routing';

/** Only the page path matters; a missing or malformed referrer names no locale. */
function pageUrl(referer: string | null): string {
  return referer !== null && URL.canParse(referer) ? referer : 'http://localhost/';
}

/**
 * The language the sharer's page rendered in, by the locale middleware's own
 * rule: the page address's prefix, then the saved preference, then
 * `Accept-Language`, then English. The page itself posts the request, and its
 * same-origin referrer policy sends its address as `Referer`; without one the
 * request's own preference headers decide.
 */
export function sharerLocale(headers: Pick<Headers, 'get'>, basePath: LocaleBasePath = ''): Locale {
  const preferences = new Headers();
  for (const name of ['cookie', 'accept-language']) {
    const value = headers.get(name);
    if (value !== null) preferences.set(name, value);
  }
  return requestLocale({ url: pageUrl(headers.get('referer')), headers: preferences }, basePath);
}
