'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { getClientLocale, setClientLocale, subscribeClientLocale } from '@daoyuan/i18n/browser';
import { localizedHref, localizedPathname, type LocaleBasePath } from '@daoyuan/i18n/routing';
import {
  DEFAULT_LOCALE,
  localize,
  translate,
  type Locale,
  type LocalizedMessages,
  type LocalizedText,
  type MessageParameters,
} from '@daoyuan/i18n/core';

type LocaleContextValue = Readonly<{
  locale: Locale;
  setLocale: (locale: Locale) => void;
  /** Use the same address for a link, a router navigation or a shallow history write. */
  localizeHref: (href: string) => string;
}>;

const LocaleContext = createContext<LocaleContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: setClientLocale,
  localizeHref: (href) => href,
});

/**
 * `localeAddress` opts a top-level site page into locale addresses: its
 * explicit `/zh/...` prefix names the rendered locale, and so do its links. A language change
 * refreshes in place (in-app requests render the saved preference whatever
 * the prefix), and `LocaleAddress` moves the address once that render arrives.
 */
export function LocaleProvider({
  children,
  initialLocale,
  localeAddress,
  onLocaleChange,
}: Readonly<{
  children: ReactNode;
  initialLocale?: Locale;
  localeAddress?: LocaleBasePath;
  onLocaleChange?: (locale: Locale) => void;
}>) {
  const getSnapshot = useCallback(
    () => getClientLocale(initialLocale, localeAddress),
    [initialLocale, localeAddress],
  );
  const getServerSnapshot = useCallback(() => initialLocale ?? DEFAULT_LOCALE, [initialLocale]);
  const locale = useSyncExternalStore(subscribeClientLocale, getSnapshot, getServerSnapshot);
  const setLocale = useCallback((selectedLocale: Locale) => {
    const persisted = setClientLocale(selectedLocale);
    if (selectedLocale !== locale && persisted) onLocaleChange?.(selectedLocale);
  }, [locale, onLocaleChange]);
  const value = useMemo<LocaleContextValue>(() => ({
    locale,
    setLocale,
    localizeHref: (href) => localeAddress === undefined ? href : localizedHref(href, locale),
  }), [locale, localeAddress, setLocale]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return <LocaleContext value={value}>{children}</LocaleContext>;
}

/**
 * Move the address bar to `locale`'s URL of the current page without
 * navigating. Write it only between navigations: the router discards a
 * pending navigation when the address changes under it.
 */
export function replaceLocaleAddress(locale: Locale, basePath: LocaleBasePath): void {
  const { pathname, search, hash } = window.location;
  const target = localizedPathname(pathname, locale, basePath);
  // Changing the language keeps the same entry, including its pagination and selection.
  if (target !== pathname) window.history.replaceState(window.history.state, '', `${target}${search}${hash}`);
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}

/**
 * The address a page link carries in the current language, so the markup alone
 * leads a visitor or a crawler to the pages of that language. A surface that
 * does not address its locale, such as a Tavern host page, keeps the link as it is.
 */
export function useLocalizedHref(href: string): string {
  return useLocale().localizeHref(href);
}

export function useTranslations<Key extends string>(messages: LocalizedMessages<Key>) {
  const { locale } = useLocale();
  return useCallback((key: Key, parameters?: MessageParameters) => (
    translate(messages, locale, key, parameters)
  ), [locale, messages]);
}

/**
 * A text-only client leaf lets server-owned markup retain its existing structure.
 * It receives one `selectMessage` result rather than a catalog so server callers serialize only that text.
 */
export function LocalizedMessage({
  message,
  params,
}: Readonly<{
  message: LocalizedText;
  params?: MessageParameters;
}>) {
  const { locale } = useLocale();
  return localize(message, locale, params);
}
