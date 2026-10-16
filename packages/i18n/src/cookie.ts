import { parseCookie, stringifySetCookie } from 'cookie';

import { parseLocale, type Locale } from '@daoyuan/i18n/core';

export const localeCookie = {
  name: 'daoyuan.locale', path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax',
} as const;

export function readLocaleCookie(cookieHeader: string | null): Locale | null {
  return parseLocale(parseCookie(cookieHeader ?? '')[localeCookie.name]);
}

export function serializeLocaleCookie(locale: Locale, secure: boolean): string {
  return stringifySetCookie(localeCookie.name, locale, { ...localeCookie, secure });
}
