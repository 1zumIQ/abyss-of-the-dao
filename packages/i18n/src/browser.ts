import { DEFAULT_LOCALE, localeFromLanguageTag, type Locale } from '@daoyuan/i18n/core';

import { pathnameLocale, type LocaleBasePath } from '@daoyuan/i18n/routing';

import { readLocaleCookie, serializeLocaleCookie } from './cookie';

const LOCALE_CHANGE_EVENT = 'daoyuan:locale-change';
let pageLocale: Locale | null = null;

function getBrowserLocale(): Locale {
  for (const language of [...window.navigator.languages, window.navigator.language]) {
    const locale = localeFromLanguageTag(language);
    if (locale) return locale;
  }
  return DEFAULT_LOCALE;
}

/**
 * The language of an embedding host page, such as a Tavern document, falling
 * back to this page's own preference when the host declares none we support.
 */
export function getHostLocale(
  hostDocument: Document | undefined = typeof document === 'undefined' ? undefined : document,
): Locale {
  return localeFromLanguageTag(hostDocument?.documentElement.lang) ?? getClientLocale();
}

/**
 * Request-rendered pages reuse their server choice instead of detecting it again.
 * A page whose address carries its locale (`addressBasePath` given) reads an
 * explicit `/zh/...` prefix before the saved preference, as the server did.
 */
export function getClientLocale(initialLocale?: Locale, addressBasePath?: LocaleBasePath): Locale {
  if (typeof window === 'undefined') return initialLocale ?? DEFAULT_LOCALE;
  if (pageLocale) return pageLocale;
  const addressLocale = addressBasePath === undefined
    ? null
    : pathnameLocale(window.location.pathname, addressBasePath);
  if (addressLocale) return addressLocale;
  try {
    const cookieLocale = readLocaleCookie(document.cookie);
    if (cookieLocale) return cookieLocale;
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Standalone embeds may not have access to cookies; the page then falls back to its initial or browser locale.
  } catch {}
  return initialLocale ?? getBrowserLocale();
}

/** Save an explicit choice; blocked cookies leave it available for this page. */
export function setClientLocale(locale: Locale): boolean {
  if (typeof window === 'undefined') return false;
  pageLocale = locale;
  let persisted = false;
  try {
    document.cookie = serializeLocaleCookie(locale, window.location.protocol === 'https:');
    persisted = readLocaleCookie(document.cookie) === locale;
    if (persisted) pageLocale = null;
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Standalone embeds can still select a language without cookie access; the result says it was not persisted.
  } catch {}
  window.dispatchEvent(new Event(LOCALE_CHANGE_EVENT));
  return persisted;
}

/** The saved preference, or `null` when the visitor never chose one or cookies are blocked. */
export function getSavedClientLocale(): Locale | null {
  if (typeof window === 'undefined') return null;
  try {
    return readLocaleCookie(document.cookie);
  } catch {
    // A context without cookie access has no saved preference.
    return null;
  }
}

export function subscribeClientLocale(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(LOCALE_CHANGE_EVENT, listener);
  return () => window.removeEventListener(LOCALE_CHANGE_EVENT, listener);
}
