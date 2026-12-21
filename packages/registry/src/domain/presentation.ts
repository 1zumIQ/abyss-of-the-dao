import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';

import { interpretReleaseRelations } from '@daoyuan/domain/resolution/historical-relations';
import type { ConsumerExactReleaseV1 } from './public-index-query';
import type { Route } from 'next';
import { registryPresentationMessages } from './translations';
import {
  workshopExactReleasePagePath,
  workshopPackageLocalNameOf,
  workshopPackagePagePath,
  workshopPackageTypeOf,
} from '@daoyuan/content/workshop-identity';

import {
  packageListQueryCodec,
  type PublicReleaseEntry,
} from './contracts';
import {
  workshopPublisherPagePath,
} from './routes';

/**
 * The owners one signed relation constrains on the chosen card, when they
 * differ from the declared target. Without a card, the published no-card
 * reading stands.
 */
export function interpretedReleaseTarget(
  kind: 'dependency' | 'conflict',
  relation: ConsumerExactReleaseV1['relations']['dependencies'][number],
  coreVersion?: string | null,
) {
  if (!coreVersion) return relation.interpretedTargetId;
  const declared = { [relation.targetId]: relation.range };
  const [interpreted] = interpretReleaseRelations({
    dependencies: kind === 'dependency' ? declared : {}, conflicts: kind === 'conflict' ? declared : {},
  }, { coreVersion });
  return interpreted!.targetIds.filter(id => id !== relation.targetId).join(', ');
}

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

export function formatCompactCount(value: number, locale: Locale = DEFAULT_LOCALE): string {
  return compactCountFormatters[locale].format(value);
}

export function formatFullCount(value: number, locale: Locale = DEFAULT_LOCALE): string {
  return fullCountFormatters[locale].format(value);
}

export function publisherInitial(displayName: string): string {
  return Array.from(displayName.trim())[0]?.toLocaleUpperCase('en-US') ?? "A";
}

/**
 * How a dense row names the owner of the entry a replacement patches: the
 * core by its ID, a package by its local name. Detail views show the whole ID.
 */
export function replacementTargetOwnerLabel(packageId: string): string {
  return workshopPackageTypeOf(packageId) === undefined ? packageId : workshopPackageLocalNameOf(packageId);
}

/** Entry kind labels are keyed by the kind itself. */
export function entryKindLabelForLocale(kind: PublicReleaseEntry['kind'], locale: Locale = DEFAULT_LOCALE): string {
  return translate(registryPresentationMessages, locale, kind);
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
