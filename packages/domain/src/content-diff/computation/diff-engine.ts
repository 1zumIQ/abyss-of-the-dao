import 'server-only';

import { diffLines } from 'diff';
import { create as createJsonDiffPatch } from 'jsondiffpatch';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import {
  reviewDiffDataSchemaV1,
  type ReviewAssetDiffV1,
  type ReviewDiffDataV1,
  type ReviewEntryDiffV1,
  type ReviewRelationDiffV1,
  type ReviewTextFileDiffV1,
} from '@daoyuan/domain/content-diff';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';

import {
  projectSubmissionForReviewDiff,
  type ReviewDiffAssetProjectionV1,
  type ReviewDiffEntryProjectionV1,
  type ReviewDiffProjectionV1,
} from './diff-projection';

function objectIdentity(value: object): string | undefined {
  if ('entryId' in value && typeof value.entryId === 'string') {
    return `entry:${value.entryId}`;
  }
  if ('assetId' in value && typeof value.assetId === 'string') {
    return `asset:${value.assetId}`;
  }
  if (
    'relation' in value
    && typeof value.relation === 'string'
    && 'targetId' in value
    && typeof value.targetId === 'string'
  ) {
    return `relation:${value.relation}:${value.targetId}`;
  }
  if ('path' in value && typeof value.path === 'string') {
    return `file:${value.path}`;
  }
  // Array items without a domain identity, such as script buttons or values
  // inside script data, match by canonical value. Unchanged items then never
  // read as changes, and any edit, insertion or reorder still reports the
  // whole array at its own pointer.
  return `value:${requireCanonicalJson(value)}`;
}

const structuredDiffOptions = {
  objectHash: objectIdentity,
  arrays: {
    detectMove: true,
    includeValueOnMove: false,
  },
} as const;
const structuredDiffer = createJsonDiffPatch({ ...structuredDiffOptions, cloneDiffValues: true });
// Overview comparisons only need presence of changes; immutable bodies do not
// need to be copied into a delta that will never leave this calculation.
const overviewDiffer = createJsonDiffPatch({ ...structuredDiffOptions, cloneDiffValues: false });

function encodePointerSegment(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

function appendPointer(pointer: string, segment: string): string {
  return `${pointer}/${encodePointerSegment(segment)}`;
}

// jsondiffpatch returns unknown values. The public diff schema validates them
// once at the output boundary, together with their final JSON pointers.
type PendingValueChange =
  | { kind: 'added'; pointer: string; after: unknown }
  | { kind: 'removed'; pointer: string; before: unknown }
  | { kind: 'changed'; pointer: string; before: unknown; after: unknown };

function changeFromTerminalDelta(
  delta: readonly unknown[],
  pointer: string,
): PendingValueChange {
  if (delta.length === 1) {
    return {
      kind: 'added',
      pointer,
      after: delta[0],
    };
  }
  if (delta.length === 3 && delta[1] === 0 && delta[2] === 0) {
    return {
      kind: 'removed',
      pointer,
      before: delta[0],
    };
  }
  return {
    kind: 'changed',
    pointer,
    before: delta[0],
    after: delta[1],
  };
}

/** Maps dependency output to the public model without exposing its raw delta. */
function mapStructuredDelta(
  delta: unknown,
  before: unknown,
  after: unknown,
  pointer = '',
): PendingValueChange[] {
  if (Array.isArray(delta)) {
    return [changeFromTerminalDelta(delta, pointer)];
  }
  if (typeof delta !== 'object' || delta === null) return [];

  const deltaRecord = delta as Readonly<Record<string, unknown>>;
  if (deltaRecord._t === 'a' && (Array.isArray(before) || Array.isArray(after))) {
    return [{
      kind: 'changed',
      pointer,
      before,
      after,
    }];
  }

  const beforeRecord = typeof before === 'object' && before !== null
    ? before as Readonly<Record<string, unknown>>
    : {};
  const afterRecord = typeof after === 'object' && after !== null
    ? after as Readonly<Record<string, unknown>>
    : {};
  return Object.keys(deltaRecord)
    .sort(compareUtf16CodeUnits)
    .flatMap((key) => mapStructuredDelta(
      deltaRecord[key],
      beforeRecord[key],
      afterRecord[key],
      appendPointer(pointer, key),
    ));
}

function countStructuredDelta(delta: unknown): number {
  if (Array.isArray(delta)) return 1;
  if (typeof delta !== 'object' || delta === null) return 0;
  const record = delta as Readonly<Record<string, unknown>>;
  if (record._t === 'a') return 1;
  return Object.values(record).reduce<number>((count, value) => (
    count + countStructuredDelta(value)
  ), 0);
}

/** Opening bodies are field data, so expose scalar paths to the existing bounded
 * metadata diff rather than hiding an added preset as one oversized object. */
function openingDiffFields(projection: ReviewDiffProjectionV1 | null): Record<string, unknown> {
  const fields: [string, unknown][] = [];
  const visit = (value: unknown, pointer: string): void => {
    if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) visit(child, appendPointer(pointer, key));
    } else fields.push([pointer, value]);
  };
  visit(projection?.openingPresets ?? {}, '/openingPresets');
  visit(projection?.openingPresetOrder ?? [], '/ordering/openingPresetOrder');
  return Object.fromEntries(fields);
}

function publicEntry(entry: ReviewDiffEntryProjectionV1) {
  return {
    entryId: entry.entryId,
    type: entry.type,
    ...(entry.operation === undefined ? {} : { operation: entry.operation }),
    content: entry.content,
  };
}

function publicAsset(asset: ReviewDiffAssetProjectionV1) {
  return {
    assetId: asset.assetId,
    label: asset.label,
    path: asset.path,
    blobId: asset.blobId,
  };
}

function publicPackage(value: ReviewDiffProjectionV1['package']) {
  if (value.type === 'dlc') {
    return {
      type: value.type,
      id: value.id,
      name: value.name,
      version: value.version,
      displayName: value.displayName,
    };
  }
  return {
    type: value.type,
    id: value.id,
    name: value.name,
    version: value.version,
    displayName: value.displayName,
    publisherId: value.publisherId,
  };
}

function movedIdentityIds<Item extends object>(
  before: readonly Item[],
  after: readonly Item[],
  getIdentity: (item: Item) => string,
): ReadonlySet<string> {
  const beforeIds = before.map(getIdentity);
  const afterIds = after.map(getIdentity);
  const positions = new Map(beforeIds.map((id, index) => [id, index]));
  if (positions.size === beforeIds.length && new Set(afterIds).size === afterIds.length) {
    // In after order, keep the smallest before index ending each LIS length.
    // This matches jsondiffpatch backtracking toward earlier before indices
    // on an LCS tie. Predecessors recover that particular subsequence.
    const tails: number[] = [];
    const previous: number[] = [];
    const moved = new Set<string>();
    for (const id of afterIds) {
      const position = positions.get(id);
      if (position === undefined) continue;
      moved.add(id);
      let low = 0;
      let high = tails.length;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (tails[mid] < position) low = mid + 1;
        else high = mid;
      }
      previous[position] = low === 0 ? -1 : tails[low - 1];
      tails[low] = position;
    }
    for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]) moved.delete(beforeIds[i]);
    return moved;
  }
  const delta = structuredDiffer.diff(beforeIds, afterIds);
  if (typeof delta !== 'object' || delta === null || Array.isArray(delta)) {
    return new Set();
  }
  const record = delta as Readonly<Record<string, unknown>>;
  const moved = new Set<string>();
  for (const [key, value] of Object.entries(record)) {
    if (!key.startsWith('_') || key === '_t' || !Array.isArray(value) || value[2] !== 3) {
      continue;
    }
    const oldIndex = Number(key.slice(1));
    const item = Number.isSafeInteger(oldIndex) ? before[oldIndex] : undefined;
    if (item) moved.add(getIdentity(item));
  }
  return moved;
}

type EntryComparison = Readonly<{
  entryId: string;
  before: ReviewDiffEntryProjectionV1 | undefined;
  after: ReviewDiffEntryProjectionV1 | undefined;
  moved: boolean;
  delta: ReturnType<typeof structuredDiffer.diff>;
}>;

function compareEntries(
  baseline: ReviewDiffProjectionV1 | null,
  current: ReviewDiffProjectionV1,
  differ: typeof structuredDiffer,
): EntryComparison[] {
  const movedIds = movedIdentityIds(
    baseline?.entries ?? [],
    current.entries,
    (entry) => entry.entryId,
  );
  const beforeById = new Map((baseline?.entries ?? []).map((entry) => [entry.entryId, entry]));
  const afterById = new Map(current.entries.map((entry) => [entry.entryId, entry]));
  const entryIds = new Set([...beforeById.keys(), ...afterById.keys()]);
  return [...entryIds].sort(compareUtf16CodeUnits).flatMap((entryId): EntryComparison[] => {
    const before = beforeById.get(entryId);
    const after = afterById.get(entryId);
    if (!before || !after) return [{ entryId, before, after, moved: false, delta: undefined }];
    // An entry that turns from an addition into a replacement, or back,
    // reports that as its own field beside the content change.
    const delta = differ.diff(
      { type: before.type, operation: before.operation ?? 'add', content: before.content },
      { type: after.type, operation: after.operation ?? 'add', content: after.content },
    );
    const moved = movedIds.has(entryId) || before.orderGroup !== after.orderGroup;
    return delta === undefined && !moved ? [] : [{ entryId, before, after, moved, delta }];
  });
}

type PendingEntryDiff = Exclude<ReviewEntryDiffV1, { kind: 'changed' }>
  | (Omit<Extract<ReviewEntryDiffV1, { kind: 'changed' }>, 'fields'> & { fields: PendingValueChange[] });

function entryChanges(comparisons: readonly EntryComparison[]) {
  return comparisons.flatMap(({ entryId, before, after, moved, delta }): PendingEntryDiff[] => {
    if (!before && after) {
      return [{ kind: 'added', entryId, afterIndex: after.order, after: publicEntry(after) }];
    }
    if (before && !after) {
      return [{ kind: 'removed', entryId, beforeIndex: before.order, before: publicEntry(before) }];
    }
    if (!before || !after) return [];
    return [{
      kind: 'changed', entryId, beforeType: before.type, afterType: after.type,
      beforeIndex: before.order, afterIndex: after.order, moved,
      fields: delta === undefined ? [] : mapStructuredDelta(
        delta, { type: before.type, content: before.content }, { type: after.type, content: after.content },
      ),
    }];
  });
}

function relationChanges(
  baseline: ReviewDiffProjectionV1 | null,
  current: ReviewDiffProjectionV1,
): ReviewRelationDiffV1[] {
  const key = (relation: ReviewDiffProjectionV1['relations'][number]) => relation.relationId;
  const beforeById = new Map((baseline?.relations ?? []).map((relation) => [key(relation), relation]));
  const afterById = new Map(current.relations.map((relation) => [key(relation), relation]));
  return [...new Set([...beforeById.keys(), ...afterById.keys()])]
    .sort(compareUtf16CodeUnits)
    .flatMap((relationId): ReviewRelationDiffV1[] => {
      const before = beforeById.get(relationId);
      const after = afterById.get(relationId);
      if (!before && after) {
        return [{
          kind: 'added' as const,
          relation: after.relation,
          targetId: after.targetId,
          beforeRange: null,
          afterRange: after.range,
        }];
      }
      if (before && !after) {
        return [{
          kind: 'removed' as const,
          relation: before.relation,
          targetId: before.targetId,
          beforeRange: before.range,
          afterRange: null,
        }];
      }
      if (!before || !after || before.range === after.range) return [];
      return [{
        kind: 'changed' as const,
        relation: after.relation,
        targetId: after.targetId,
        beforeRange: before.range,
        afterRange: after.range,
      }];
    });
}

function assetChanges(
  baseline: ReviewDiffProjectionV1 | null,
  current: ReviewDiffProjectionV1,
): ReviewAssetDiffV1[] {
  const beforeById = new Map((baseline?.assets ?? []).map((asset) => [asset.assetId, asset]));
  const afterById = new Map(current.assets.map((asset) => [asset.assetId, asset]));
  return [...new Set([...beforeById.keys(), ...afterById.keys()])]
    .sort(compareUtf16CodeUnits)
    .flatMap((assetId): ReviewAssetDiffV1[] => {
      const before = beforeById.get(assetId);
      const after = afterById.get(assetId);
      if (!before && after) {
        return [{ kind: 'added' as const, assetId, after: publicAsset(after) }];
      }
      if (before && !after) {
        return [{ kind: 'removed' as const, assetId, before: publicAsset(before) }];
      }
      if (
        !before
        || !after
        || (
          before.label === after.label
          && before.path === after.path
          && before.blobId === after.blobId
        )
      ) return [];
      return [{
        kind: 'changed' as const,
        assetId,
        before: publicAsset(before),
        after: publicAsset(after),
        pathChange: before.path === after.path
          ? null
          : { before: before.path, after: after.path },
        contentChange: before.blobId === after.blobId
          ? null
          : { before: before.blobId, after: after.blobId },
        metadataChanges: before.label === after.label
          ? []
          : [{ kind: 'changed', pointer: '/label', before: before.label, after: after.label }],
      }];
    });
}

function textParts(before: string, after: string) {
  return diffLines(before, after).map((part) => ({
    kind: part.added ? 'added' as const : part.removed ? 'removed' as const : 'equal' as const,
    value: part.value,
    lineCount: part.count ?? 0,
  }));
}

function textFileChange(input: Readonly<{
  path: string;
  before: string | null;
  after: string | null;
  beforeIndex: number | null;
  afterIndex: number | null;
  moved?: boolean;
}>, includeTextParts: boolean): ReviewTextFileDiffV1 | null {
  const { before, after } = input;
  const moved = input.moved ?? false;
  if (before === after && !moved) return null;
  return {
    path: input.path,
    kind: before === null ? 'added' : after === null ? 'removed' : 'changed',
    beforeIndex: input.beforeIndex,
    afterIndex: input.afterIndex,
    moved,
    parts: includeTextParts ? textParts(before ?? '', after ?? '') : [],
  };
}

function styleChanges(
  baseline: ReviewDiffProjectionV1 | null,
  current: ReviewDiffProjectionV1,
  includeTextParts: boolean,
): ReviewTextFileDiffV1[] {
  const movedPaths = movedIdentityIds(
    baseline?.styles ?? [],
    current.styles,
    (style) => style.path,
  );
  const beforeByPath = new Map((baseline?.styles ?? []).map((style) => [style.path, style]));
  const afterByPath = new Map(current.styles.map((style) => [style.path, style]));
  return [...new Set([...beforeByPath.keys(), ...afterByPath.keys()])]
    .sort(compareUtf16CodeUnits)
    .flatMap((path) => {
      const before = beforeByPath.get(path);
      const after = afterByPath.get(path);
      const change = textFileChange({
        path,
        before: before?.content ?? null,
        after: after?.content ?? null,
        beforeIndex: before?.order ?? null,
        afterIndex: after?.order ?? null,
        moved: movedPaths.has(path),
      }, includeTextParts);
      return change === null ? [] : [change];
    });
}

/**
 * Computes one deterministic server-side diff for both author and reviewer
 * surfaces. The nullable baseline is the explicit first-release contract.
 */
export function createReviewDiff(input: Readonly<{
  baseline: StoredSubmissionContentData | null;
  current: StoredSubmissionContentData;
}>): ReviewDiffDataV1 {
  return reviewDiffDataSchemaV1.parse(calculateReviewDiff({
    baseline: input.baseline === null
      ? null
      : projectSubmissionForReviewDiff(input.baseline),
    current: projectSubmissionForReviewDiff(input.current),
  }, true));
}

/**
 * Shared deterministic engine for already validated projections: callers parse
 * untrusted or incomplete content with `reviewDiffProjectionSchemaV1` first.
 */
export function createReviewDiffFromProjections(input: Readonly<{
  baseline: ReviewDiffProjectionV1 | null;
  current: ReviewDiffProjectionV1;
}>): ReviewDiffDataV1 {
  return reviewDiffDataSchemaV1.parse(calculateReviewDiff(input, true));
}

function calculateReviewDiff({ baseline, current }: Readonly<{
  baseline: ReviewDiffProjectionV1 | null;
  current: ReviewDiffProjectionV1;
}>, includeDetails: boolean) {
  const differ = includeDetails ? structuredDiffer : overviewDiffer;
  const packageDelta = differ.diff(baseline?.package ?? {}, current.package);
  const packageChanges = !includeDetails || packageDelta === undefined
    ? []
    : mapStructuredDelta(packageDelta, baseline?.package ?? {}, current.package)
      .sort((left, right) => compareUtf16CodeUnits(left.pointer, right.pointer));
  const beforeOpening = openingDiffFields(baseline);
  const afterOpening = openingDiffFields(current);
  const openingDelta = differ.diff(beforeOpening, afterOpening);
  if (includeDetails && openingDelta !== undefined) {
    packageChanges.push(...mapStructuredDelta(openingDelta, beforeOpening, afterOpening).map((change) => ({
      ...change, pointer: change.pointer.slice(1).replaceAll('~1', '/').replaceAll('~0', '~'),
    })));
    packageChanges.sort((left, right) => compareUtf16CodeUnits(left.pointer, right.pointer));
  }
  const relations = relationChanges(baseline, current);
  const entryComparisons = compareEntries(baseline, current, differ);
  const entries = includeDetails ? entryChanges(entryComparisons) : undefined;
  const assets = assetChanges(baseline, current);
  const readme = textFileChange({
    path: 'README.md',
    before: baseline?.readme ?? null,
    after: current.readme,
    beforeIndex: baseline?.readme === null || baseline === null ? null : 0,
    afterIndex: current.readme === null ? null : 0,
  }, includeDetails);
  const styles = styleChanges(baseline, current, includeDetails);

  return {
    isInitialRelease: baseline === null,
    baselinePackage: baseline === null ? null : publicPackage(baseline.package),
    currentPackage: publicPackage(current.package),
    packageChanges,
    relationChanges: relations,
    entryChanges: entries,
    assetChanges: assets,
    readmeChange: readme,
    styleChanges: styles,
    summary: {
      packageFieldChanges: includeDetails ? packageChanges.length
        : countStructuredDelta(packageDelta) + countStructuredDelta(openingDelta),
      relationChanges: relations.length,
      entryChanges: entryComparisons.length,
      assetChanges: assets.length,
      textFileChanges: styles.length + (readme === null ? 0 : 1),
    },
  };
}

/** The same change calculation as the full diff, without line-diff generation
 * or validating/cloning change bodies that the overview does not expose. */
export function createReviewDiffMetadata(input: Readonly<{
  baseline: StoredSubmissionContentData | null;
  current: StoredSubmissionContentData;
}>): ReviewDiffMetadata {
  const diff = calculateReviewDiff({
    baseline: input.baseline === null ? null : projectSubmissionForReviewDiff(input.baseline),
    current: projectSubmissionForReviewDiff(input.current),
  }, false);
  return {
    isInitialRelease: diff.isInitialRelease,
    baselinePackage: diff.baselinePackage,
    currentPackage: diff.currentPackage,
    summary: diff.summary,
  };
}

export type ReviewDiffMetadata = Pick<ReviewDiffDataV1,
  'isInitialRelease' | 'baselinePackage' | 'currentPackage' | 'summary'>;
