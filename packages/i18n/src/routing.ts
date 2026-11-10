import { DEFAULT_LOCALE, parseLocale, type Locale } from '@daoyuan/i18n/core';

import { readLocaleCookie } from './cookie';

/** SSR can see the internal route; navigation UI always interprets the public path. */
export function publicPathname(pathname: string, basePath: '' | '/workshop' = ''): string {
  if (basePath && pathname !== basePath && !pathname.startsWith(`${basePath}/`)) return pathname;
  const locale = parseLocale(pathname.slice(basePath.length).split('/')[1]);
  return locale ? `${basePath}${pathname.slice(basePath.length + locale.length + 1)}` || '/' : pathname;
}

/** The supported language an `Accept-Language` header prefers most, by quality then order. */
function acceptedLocale(header: string | null): Locale | null {
  const ranges = (header ?? '').split(',').flatMap((part, order) => {
    const [range = '', ...parameters] = part.trim().split(';');
    const quality = parameters.map((parameter) => /^\s*q=([0-9.]+)\s*$/iu.exec(parameter)?.[1]).find(Boolean);
    const weight = quality === undefined ? 1 : Number(quality);
    const locale = parseLocale(range.trim().split('-')[0]?.toLowerCase());
    return locale !== null && Number.isFinite(weight) && weight > 0 ? [{ locale, weight, order }] : [];
  });
  ranges.sort((left, right) => right.weight - left.weight || left.order - right.order);
  return ranges[0]?.locale ?? null;
}

/**
 * The locale a request renders in, by the rule of the locale middleware: an
 * explicit URL prefix, then the saved preference, then `Accept-Language`,
 * then English. For responses answered outside the framework render.
 */
export function requestLocale(request: Pick<Request, 'url' | 'headers'>, basePath: '' | '/workshop' = ''): Locale {
  const pathname = new URL(request.url).pathname;
  const prefixed = publicPathname(pathname, basePath) === pathname
    ? null
    : parseLocale(pathname.slice(basePath.length).split('/')[1]);
  return prefixed
    ?? readLocaleCookie(request.headers.get('cookie'))
    ?? acceptedLocale(request.headers.get('accept-language'))
    ?? DEFAULT_LOCALE;
}
