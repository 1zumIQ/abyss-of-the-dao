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
import { localizedPathname, type LocaleBasePath } from '@daoyuan/i18n/routing';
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
}>;

const LocaleContext = createContext<LocaleContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: setClientLocale,
});

/**
 * `localeAddress` opts a top-level site page into locale addresses: its
 * explicit `/zh/...` prefix names the rendered locale. A language change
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
  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);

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
  // The router integrates native history writes, so its pathname follows.
  if (target !== pathname) window.history.replaceState(null, '', `${target}${search}${hash}`);
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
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
