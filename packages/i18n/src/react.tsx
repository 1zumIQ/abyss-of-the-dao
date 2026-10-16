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

function getServerLocale(): Locale {
  return DEFAULT_LOCALE;
}

export function LocaleProvider({ children }: Readonly<{ children: ReactNode }>) {
  const locale = useSyncExternalStore(subscribeClientLocale, getClientLocale, getServerLocale);
  const value = useMemo(() => ({ locale, setLocale: setClientLocale }), [locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return <LocaleContext value={value}>{children}</LocaleContext>;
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
