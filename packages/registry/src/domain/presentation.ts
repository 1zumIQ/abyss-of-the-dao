import type { WorkshopRelationKind } from '@daoyuan/domain/mod-content/primitives';
import { DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';

import { interpretReleaseRelations } from '@daoyuan/domain/resolution/historical-relations';
import type { ConsumerExactReleaseV1 } from './public-index-query';
import type { Route } from 'next';
import {
  workshopExactReleasePagePath,
  workshopPackageLocalNameOf,
  workshopPackagePagePath,
  workshopPackageTypeOf,
} from '@daoyuan/content/workshop-identity';

import type { PackageListQueryScopeV1 } from './contracts';
import {
  workshopPublisherPagePath,
} from './routes';

/**
 * The owners one signed relation constrains on the chosen card, when they
 * differ from the declared target. Without a card, the published no-card
 * reading stands.
 */
export function interpretedReleaseTarget(
  kind: WorkshopRelationKind,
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

const publishedDateFormatter = (locale: Locale) => new Intl.DateTimeFormat(locale, {
  dateStyle: 'medium',
  timeZone: 'Asia/Shanghai',
});
const publishedDateFormatters = { en: publishedDateFormatter('en'), zh: publishedDateFormatter('zh') };

const compactPublishedDateFormatter = (locale: Locale) => new Intl.DateTimeFormat(locale, {
  year: '2-digit',
  month: 'numeric',
  day: 'numeric',
  timeZone: 'Asia/Shanghai',
});
const compactPublishedDateFormatters = { en: compactPublishedDateFormatter('en'), zh: compactPublishedDateFormatter('zh') };

const compactCountFormatter = (locale: Locale) => new Intl.NumberFormat(locale, {
  compactDisplay: 'short',
  maximumFractionDigits: 1,
  notation: 'compact',
});
const compactCountFormatters = { en: compactCountFormatter('en'), zh: compactCountFormatter('zh') };

const fullCountFormatter = (locale: Locale) => new Intl.NumberFormat(locale);
const fullCountFormatters = { en: fullCountFormatter('en'), zh: fullCountFormatter('zh') };

export function workshopDirectoryPath(
  query: PackageListQueryScopeV1,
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
