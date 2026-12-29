import {
  reviewDiffAssetLabel,
  reviewDiffAssetSubject,
  reviewDiffChangeTotals,
  reviewDiffRelationRanges,
  reviewDiffScalarText,
} from '@daoyuan/domain/content-diff';
import { translate, type Locale } from '@daoyuan/i18n/core';

import type { WorkshopAuthoringDraftDiffTransport } from '@daoyuan/editor/authoring/domain';

import { formatBytes } from '../assets/asset-files';
import { entryTypeLabel } from '../entries/kinds/presentation';
import { messages } from './messages';

type Diff = WorkshopAuthoringDraftDiffTransport['diff'];

export type ReleaseChangeOp = 'added' | 'changed' | 'removed';
export type ReleaseChangeCategoryId = 'work' | 'relations' | 'entries' | 'images' | 'readme';

/** One row of the change list: what changed, where, and its value in this version. */
export interface ReleaseChangeRow {
  readonly key: string;
  readonly op: ReleaseChangeOp;
  readonly label: string;
  readonly path: string;
  readonly value: string;
}

export interface ReleaseChangeCategory {
  /** Every change in the category, including the ones the bounded diff does not carry. */
  readonly total: number;
  readonly rows: readonly ReleaseChangeRow[];
}

export const RELEASE_CHANGE_CATEGORY_IDS: readonly ReleaseChangeCategoryId[] = [
  'work',
  'relations',
  'entries',
  'images',
  'readme',
];

const CATEGORY_LABEL_KEYS = {
  work: 'releasechanges.workInformation',
  relations: 'releasechanges.dependenciesAndConflicts',
  entries: 'releasechanges.entries',
  images: 'releasechanges.imagesAndStyles',
  readme: 'releasechanges.readme',
} as const satisfies Record<ReleaseChangeCategoryId, string>;

/** Work information pointers read by their field name; unknown pointers keep the pointer itself. */
function packageFieldLabel(pointer: string, locale: Locale): string {
  const field = pointer.split('/')[1] ?? '';
  switch (field) {
    case 'version': return translate(messages, locale, 'releasechanges.fieldVersion');
    case 'displayName': return translate(messages, locale, 'releasechanges.fieldName');
    case 'summary': return translate(messages, locale, 'releasechanges.fieldSummary');
    case 'tags': return translate(messages, locale, 'releasechanges.fieldTags');
    case 'openingPresets':
    case 'ordering': return translate(messages, locale, 'releasechanges.fieldOpeningPresets');
    default: return pointer || '/';
  }
}

function byteText(bytes: number, locale: Locale): string {
  return translate(messages, locale, 'releasechanges.bytes', {
    value1: formatBytes(bytes),
  });
}

/** Work information reads in the order of the Basic info form; other fields follow in pointer order. */
const PACKAGE_FIELD_ORDER = ['version', 'displayName', 'summary', 'tags'];

function packageFieldRank(pointer: string): number {
  const rank = PACKAGE_FIELD_ORDER.indexOf(pointer.split('/')[1] ?? '');
  return rank === -1 ? PACKAGE_FIELD_ORDER.length : rank;
}

function workRows(diff: Diff, locale: Locale): ReleaseChangeRow[] {
  const ordered = [...diff.packageChanges].sort(
    (left, right) => packageFieldRank(left.pointer) - packageFieldRank(right.pointer),
  );
  return ordered.map((change) => ({
    key: `${change.kind}:${change.pointer}`,
    op: change.kind,
    label: packageFieldLabel(change.pointer, locale),
    path: change.pointer || '/',
    // A version reads as the step from the compared release; other fields show their value in this version.
    value: change.kind === 'changed' && change.pointer === '/version'
      ? `${reviewDiffScalarText(change.before)} → ${reviewDiffScalarText(change.after)}`
      : reviewDiffScalarText(change.kind === 'removed' ? change.before : change.after),
  }));
}

function relationRows(diff: Diff, locale: Locale): ReleaseChangeRow[] {
  return diff.relationChanges.map((change) => {
    const dependency = change.relation === 'dependency';
    const ranges = reviewDiffRelationRanges(change);
    const range = change.kind === 'changed'
      ? `${ranges.before} → ${ranges.after}`
      : change.kind === 'removed' ? ranges.before : ranges.after;
    return {
      key: `${change.relation}:${change.targetId}`,
      op: change.kind,
      label: translate(messages, locale, dependency ? 'releasechanges.dependency' : 'releasechanges.conflict', {
        value1: change.targetId,
      }),
      path: `/${dependency ? 'dependencies' : 'conflicts'}/${change.targetId}`,
      value: range,
    };
  });
}

function entryRows(
  diff: Diff,
  entryLabels: WorkshopAuthoringDraftDiffTransport['entryLabels'],
  locale: Locale,
): ReleaseChangeRow[] {
  return diff.entryChanges.map((change) => {
    const type = change.kind === 'removed' ? change.beforeType : change.afterType;
    const parts = [entryTypeLabel(type, locale)];
    if (change.kind === 'changed') {
      if (change.fieldChangeCount > 0) {
        parts.push(translate(messages, locale, change.fieldChangeCount === 1 ? 'releasechanges.fieldsChangedOne' : 'releasechanges.fieldsChanged', {
          value1: String(change.fieldChangeCount),
        }));
      }
      if (change.moved) parts.push(translate(messages, locale, 'releasechanges.moved'));
    }
    return {
      key: change.entryId,
      op: change.kind,
      label: entryLabels[change.entryId] ?? change.entryId,
      path: `/entries/${change.entryId}`,
      value: parts.join(' · '),
    };
  });
}

function imageRows(diff: Diff, locale: Locale): ReleaseChangeRow[] {
  const assets = diff.assetChanges.map((change): ReleaseChangeRow => {
    const asset = reviewDiffAssetSubject(change);
    let value = asset.path;
    if (change.kind === 'changed') {
      if (change.pathChange) value = `${change.pathChange.before} → ${change.pathChange.after}`;
      else if (change.contentChanged) value = translate(messages, locale, 'releasechanges.imageReplaced');
    }
    return {
      key: `asset:${change.assetId}`,
      op: change.kind,
      label: reviewDiffAssetLabel(asset),
      path: `/${asset.path}`,
      value,
    };
  });
  const styles = diff.styleChanges.map((change): ReleaseChangeRow => ({
    key: `style:${change.path}`,
    op: change.kind,
    label: change.path,
    path: `/${change.path}`,
    value: byteText(change.kind === 'removed' ? change.beforeByteLength : change.afterByteLength, locale),
  }));
  return [...assets, ...styles];
}

function readmeRows(diff: Diff, locale: Locale): ReleaseChangeRow[] {
  const change = diff.readmeChange;
  if (change === null) return [];
  return [{
    key: `readme:${change.path}`,
    op: change.kind,
    label: translate(messages, locale, 'releasechanges.readme'),
    path: `/${change.path}`,
    value: byteText(change.kind === 'removed' ? change.beforeByteLength : change.afterByteLength, locale),
  }];
}

/** Groups the bounded draft diff into the five change categories of the release page. */
export function releaseChangeCategories(
  diff: Diff,
  entryLabels: WorkshopAuthoringDraftDiffTransport['entryLabels'],
  locale: Locale,
): Readonly<Record<ReleaseChangeCategoryId, ReleaseChangeCategory>> {
  const totals = reviewDiffChangeTotals(diff);
  return {
    work: { total: totals.packageFields, rows: workRows(diff, locale) },
    relations: { total: totals.relations, rows: relationRows(diff, locale) },
    entries: { total: totals.entries, rows: entryRows(diff, entryLabels, locale) },
    images: { total: totals.assets + totals.styles, rows: imageRows(diff, locale) },
    readme: { total: totals.readme, rows: readmeRows(diff, locale) },
  };
}

export function releaseChangeCategoryLabel(id: ReleaseChangeCategoryId, locale: Locale): string {
  return translate(messages, locale, CATEGORY_LABEL_KEYS[id]);
}
