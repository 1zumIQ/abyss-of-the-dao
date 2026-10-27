import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';

import type { Route } from 'next';
import { registryPresentationMessages } from './translations';
import {
  workshopExactReleasePagePath,
  workshopPackagePagePath,
} from '@daoyuan/domain/entry-index';

import {
  packageListQueryCodec,
  type PublicReleaseEntryV2,
} from './contracts';
import {
  workshopPublisherPagePath,
} from './routes';

export type PublicDirectoryQuery = ReturnType<
  typeof packageListQueryCodec.decode
>['data'];

const publishedDateFormatter = (locale: Locale) => new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
  dateStyle: 'medium',
  timeZone: 'Asia/Shanghai',
});
const publishedDateFormatters = { en: publishedDateFormatter('en'), zh: publishedDateFormatter('zh') };

const compactPublishedDateFormatter = (locale: Locale) => new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
  year: '2-digit',
  month: 'numeric',
  day: 'numeric',
  timeZone: 'Asia/Shanghai',
});
const compactPublishedDateFormatters = { en: compactPublishedDateFormatter('en'), zh: compactPublishedDateFormatter('zh') };

const compactNumberFormatter = (locale: Locale) => new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
  maximumFractionDigits: 1,
});
const compactNumberFormatters = { en: compactNumberFormatter('en'), zh: compactNumberFormatter('zh') };

const compactCountFormatter = (locale: Locale) => new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
  compactDisplay: 'short',
  maximumFractionDigits: 1,
  notation: 'compact',
});
const compactCountFormatters = { en: compactCountFormatter('en'), zh: compactCountFormatter('zh') };

const fullCountFormatter = (locale: Locale) => new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US');
const fullCountFormatters = { en: fullCountFormatter('en'), zh: fullCountFormatter('zh') };

export function workshopDirectoryPath(
  query: Pick<PublicDirectoryQuery, 'query' | 'type' | 'tag'>,
): Route {
  const search = new URLSearchParams();
  if (query.query) search.set('query', query.query);
  if (query.type !== 'all') search.set('type', query.type);
  if (query.tag !== null) search.set('tag', query.tag);
  const encoded = search.toString();
  return (encoded.length > 0 ? `/workshop?${encoded}` : '/workshop') as Route;
}

export function packagePageRoute(packageId: string): Route {
  return workshopPackagePagePath(packageId) as Route;
}

export function exactReleasePageRoute(packageId: string, version: string): Route {
  return workshopExactReleasePagePath(packageId, version) as Route;
}

export function publisherPageRoute(publisherId: string): Route {
  return workshopPublisherPagePath(publisherId) as Route;
}

export function formatPublishedDate(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return publishedDateFormatters[locale].format(new Date(value));
}

/** Compact publication date for dense card metadata, avoiding long date labels. */
export function formatPublishedDateCompact(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return compactPublishedDateFormatters[locale].format(new Date(value));
}

export function formatBytes(value: number, locale: Locale = DEFAULT_LOCALE): string {
  if (value < 1_024) return `${value} B`;
  if (value < 1_024 ** 2) {
    return `${compactNumberFormatters[locale].format(value / 1_024)} KiB`;
  }
  return `${compactNumberFormatters[locale].format(value / (1_024 ** 2))} MiB`;
}

export function formatCompactCount(value: number, locale: Locale = DEFAULT_LOCALE): string {
  return compactCountFormatters[locale].format(value);
}

export function formatFullCount(value: number, locale: Locale = DEFAULT_LOCALE): string {
  return fullCountFormatters[locale].format(value);
}

export function publisherInitial(displayName: string): string {
  return Array.from(displayName.trim())[0]?.toLocaleUpperCase('en-US') ?? "A";
}

export function entryKindLabelsForLocale(locale: Locale = DEFAULT_LOCALE) {
  return {
    worldbook: translate(registryPresentationMessages, locale, 'worldbook'),
    character: translate(registryPresentationMessages, locale, 'character'),
    regex: translate(registryPresentationMessages, locale, 'regex'),
    script: translate(registryPresentationMessages, locale, 'script'),
  } satisfies Record<PublicReleaseEntryV2['kind'], string>;
}

/** Worldbook insertion-position labels for extensions.position 0–7. */
export function worldbookPositionLabelsForLocale(locale: Locale = DEFAULT_LOCALE) {
  return [
    'position_0', 'position_1', 'position_2', 'position_3',
    'position_4', 'position_5', 'position_6', 'position_7',
  ].map((key) => translate(registryPresentationMessages, locale, key as keyof typeof registryPresentationMessages.en));
}

/** Regex placement labels for placement 1, 2, 3, 5, and 6. */
export function regexPlacementLabelsForLocale(locale: Locale = DEFAULT_LOCALE): Readonly<Record<number, string>> {
  return {
    1: translate(registryPresentationMessages, locale, 'placement_1'),
    2: translate(registryPresentationMessages, locale, 'placement_2'),
    3: translate(registryPresentationMessages, locale, 'placement_3'),
    5: translate(registryPresentationMessages, locale, 'placement_5'),
    6: translate(registryPresentationMessages, locale, 'placement_6'),
  };
}
