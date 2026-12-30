'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { getClientLocale, setClientLocale, subscribeClientLocale } from '@daoyuan/i18n/browser';
import { localizedHref } from '@daoyuan/i18n/routing';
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
 * The language of everything below it. A page the server rendered passes its
 * locale as `initialLocale` and follows it from render to render; any other
 * page detects the visitor's preference. A choice made here shows at once and
 * holds until the server renders it (`onLocaleChange` asks for that render),
 * so an earlier render never answers for the language again.
 *
 * `localizesLinks` opts a page whose address names its locale into links that
 * do too. A surface without such an address keeps its links as they are.
 */
export function LocaleProvider({
  children,
  initialLocale,
  localizesLinks = false,
  onLocaleChange,
}: Readonly<{
  children: ReactNode;
  initialLocale?: Locale;
  localizesLinks?: boolean;
  onLocaleChange?: (locale: Locale) => void;
}>) {
  const rendered = useSyncExternalStore(
    subscribeClientLocale,
    () => initialLocale ?? getClientLocale(),
    () => initialLocale ?? DEFAULT_LOCALE,
  );
  const [choice, setChoice] = useState<Locale | null>(null);
  if (choice === rendered) setChoice(null);
  const locale = choice ?? rendered;
  const setLocale = useCallback((selectedLocale: Locale) => {
    const persisted = setClientLocale(selectedLocale);
    setChoice(selectedLocale);
    if (selectedLocale !== locale && persisted) onLocaleChange?.(selectedLocale);
  }, [locale, onLocaleChange]);
  const value = useMemo<LocaleContextValue>(() => ({
    locale,
    setLocale,
    localizeHref: (href) => localizesLinks ? localizedHref(href, locale) : href,
  }), [locale, localizesLinks, setLocale]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return <LocaleContext value={value}>{children}</LocaleContext>;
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
