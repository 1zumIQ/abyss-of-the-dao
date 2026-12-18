import { translate, type Locale } from '@daoyuan/i18n/core';

import type { WorkshopAuthoringDraftDiffTransport } from '@daoyuan/editor/authoring/domain';

import { entryTypeLabel } from '../entries/kinds';
import { messages } from './messages';

type Diff = WorkshopAuthoringDraftDiffTransport['diff'];
type Scalar = string | number | boolean | null;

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
  readonly id: ReleaseChangeCategoryId;
  readonly label: string;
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

const KNOWN_ENTRY_TYPES = new Set(['worldbook', 'character', 'regex', 'script']);

function scalarText(value: Scalar | undefined): string {
  if (value === undefined || value === null) return '∅';
  return String(value);
}

function changeValue(change: Readonly<{ kind: ReleaseChangeOp; before?: Scalar; after?: Scalar }>): string {
  if (change.kind === 'removed') return scalarText(change.before);
  return scalarText(change.after);
}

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

function entryTypeText(type: string, locale: Locale): string {
  return KNOWN_ENTRY_TYPES.has(type)
    ? entryTypeLabel(type as Parameters<typeof entryTypeLabel>[0], locale)
    : type;
}

function byteText(bytes: number, locale: Locale): string {
  return translate(messages, locale, 'releasechanges.bytes', {
    value1: bytes.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US'),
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
      ? `${scalarText(change.before)} → ${scalarText(change.after)}`
      : changeValue(change),
  }));
}

function relationRows(diff: Diff, locale: Locale): ReleaseChangeRow[] {
  return diff.relationChanges.map((change) => {
    const dependency = change.relation === 'dependency';
    const range = change.kind === 'changed'
      ? `${change.beforeRange ?? '∅'} → ${change.afterRange ?? '∅'}`
      : (change.kind === 'removed' ? change.beforeRange : change.afterRange) ?? '∅';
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
  entryLabels: ReadonlyMap<string, string>,
  locale: Locale,
): ReleaseChangeRow[] {
  return diff.entryChanges.map((change) => {
    const type = change.kind === 'removed' ? change.beforeType : change.afterType;
    const parts = [entryTypeText(type, locale)];
    if (change.kind === 'changed') {
      if (change.fieldChangeCount > 0) {
        parts.push(translate(messages, locale, 'releasechanges.fieldsChanged', {
          value1: String(change.fieldChangeCount),
        }));
      }
      if (change.moved) parts.push(translate(messages, locale, 'releasechanges.moved'));
    }
    return {
      key: change.entryId,
      op: change.kind,
      label: entryLabels.get(change.entryId) ?? change.entryId,
      path: `/entries/${change.entryId}`,
      value: parts.join(' · '),
    };
  });
}

function imageRows(diff: Diff, locale: Locale): ReleaseChangeRow[] {
  const assets = diff.assetChanges.map((change): ReleaseChangeRow => {
    const asset = change.kind === 'removed' ? change.before : change.after;
    let value = asset.path;
    if (change.kind === 'changed') {
      if (change.pathChange) value = `${change.pathChange.before} → ${change.pathChange.after}`;
      else if (change.contentChanged) value = translate(messages, locale, 'releasechanges.imageReplaced');
    }
    return {
      key: `asset:${change.assetId}`,
      op: change.kind,
      label: asset.label || asset.path,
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
  entryLabels: ReadonlyMap<string, string>,
  locale: Locale,
): readonly ReleaseChangeCategory[] {
  return [
    {
      id: 'work',
      label: translate(messages, locale, 'releasechanges.workInformation'),
      total: diff.summary.packageFieldChanges,
      rows: workRows(diff, locale),
    },
    {
      id: 'relations',
      label: translate(messages, locale, 'releasechanges.dependenciesAndConflicts'),
      total: diff.summary.relationChanges,
      rows: relationRows(diff, locale),
    },
    {
      id: 'entries',
      label: translate(messages, locale, 'releasechanges.entries'),
      total: diff.summary.entryChanges,
      rows: entryRows(diff, entryLabels, locale),
    },
    {
      id: 'images',
      label: translate(messages, locale, 'releasechanges.imagesAndStyles'),
      total: diff.summary.assetChanges + diff.sections.styleChanges.totalCount,
      rows: imageRows(diff, locale),
    },
    {
      id: 'readme',
      label: translate(messages, locale, 'releasechanges.readme'),
      total: diff.readmeChange === null ? 0 : 1,
      rows: readmeRows(diff, locale),
    },
  ];
}

/** Category labels for the rail before the diff has loaded. */
export function releaseChangeCategoryLabel(id: ReleaseChangeCategoryId, locale: Locale): string {
  const keys = {
    work: 'releasechanges.workInformation',
    relations: 'releasechanges.dependenciesAndConflicts',
    entries: 'releasechanges.entries',
    images: 'releasechanges.imagesAndStyles',
    readme: 'releasechanges.readme',
  } as const;
  return translate(messages, locale, keys[id]);
}
