import 'server-only';

import type { Route } from 'next';
import { redirect } from 'next/navigation';

import { DEFAULT_LOCALE, parseLocale } from '@daoyuan/i18n/core';
import { localizedHref } from '@daoyuan/i18n/routing';

/**
 * Redirects a page below `[locale]` to another page of the site in its own
 * language, so a `/zh/...` address never answers with an English page.
 * `routeLocale` is the page's `locale` param.
 */
export function redirectInLocale(routeLocale: string, href: Route): never {
  redirect(localizedHref(href, parseLocale(routeLocale) ?? DEFAULT_LOCALE));
}
