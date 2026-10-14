import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { DEFAULT_LOCALE, localeSchema, parseLocale, type Locale } from '@daoyuan/i18n/core';

export const LOCALE_STORAGE_KEY = 'daoyuan.locale';
const LOCALE_CHANGE_EVENT = 'daoyuan:locale-change';

// This new durable lineage starts at v1. Keep this schema frozen when adding a
// later writer: preferences can outlive a deployment and cross independent zones.
const localePreferenceDataSchemaV1 = z.object({ locale: z.enum(['en', 'zh']) });
const localePreferenceCodec = createVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: localePreferenceDataSchemaV1,
  persistedSchema: createEnvelopeSchema(1, localePreferenceDataSchemaV1),
  migrate: (envelope) => envelope.data,
});

let volatileLocale: Locale | null = null;

function getBrowserLocale(): Locale {
  for (const language of [...window.navigator.languages, window.navigator.language]) {
    const locale = parseLocale(language.split('-')[0]?.toLowerCase());
    if (locale) return locale;
  }
  return DEFAULT_LOCALE;
}

/** Restores an explicit preference before using the browser's supported language. */
export function getClientLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  if (volatileLocale) return volatileLocale;
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (raw !== null) {
      const parsed = localePreferenceCodec.safeDecodeJson(raw);
      if (parsed.success) return parsed.data.data.locale;
    }
  } catch {
    // Browser language remains available when persistence is unavailable.
  }
  return getBrowserLocale();
}

export function setClientLocale(locale: Locale): void {
  const parsedLocale = localeSchema.parse(locale);
  if (typeof window === 'undefined') return;
  volatileLocale = parsedLocale;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, localePreferenceCodec.encodeJson({ locale: parsedLocale }));
    volatileLocale = null;
  } catch {
    // Language selection still works for this page when persistence is unavailable.
  }
  window.dispatchEvent(new Event(LOCALE_CHANGE_EVENT));
}

export function subscribeClientLocale(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent): void => {
    if (event.key !== LOCALE_STORAGE_KEY && event.key !== null) return;
    volatileLocale = null;
    listener();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(LOCALE_CHANGE_EVENT, listener);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(LOCALE_CHANGE_EVENT, listener);
  };
}
