import 'server-only';

import type { ReviewEntryDiffV1 } from '@daoyuan/domain/content-diff';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import type { ReviewDiffConversionTransportV1 } from '@daoyuan/review/domain';

type ConvertedEntry = Extract<ReviewEntryDiffV1, { kind: 'changed' }>;
type EntryField = ConvertedEntry['fields'][number];

function sameChange(left: EntryField, right: EntryField): boolean {
  return left.kind === right.kind && canonicalJsonEquals(left, right);
}

/**
 * Groups entries that changed kind in the same way: from and to the same kinds,
 * with the same fields changed. An author converts many entries at once, and
 * each conversion touches the same fields, so together they read as one change.
 */
export function reviewDiffConversions(changes: readonly ReviewEntryDiffV1[]): ReviewDiffConversionTransportV1[] {
  const groups = new Map<string, ConvertedEntry[]>();
  for (const change of changes) {
    if (change.kind !== 'changed' || change.beforeType === change.afterType) continue;
    const key = JSON.stringify([change.beforeType, change.afterType, change.fields.map(({ kind, pointer }) => [kind, pointer])]);
    const group = groups.get(key);
    if (group) group.push(change);
    else groups.set(key, [change]);
  }
  return [...groups.values()].flatMap(([first, ...rest]) => (first === undefined || rest.length === 0 ? [] : [{
    beforeType: first.beforeType,
    afterType: first.afterType,
    entryIds: [first, ...rest].map(({ entryId }) => entryId),
    fields: first.fields.map((field, index) => (
      rest.every(({ fields }) => sameChange(field, fields[index]!)) ? field : { kind: 'varies' as const, pointer: field.pointer }
    )),
  }]));
}
