import 'server-only';

import { projectReviewEntryChange, type ReviewEntryDiffV1 } from '@daoyuan/domain/content-diff';
import {
  createReviewEntryDiffs,
  reviewReplacementContent,
  type ReviewDiffEntryProjectionV1,
} from '@daoyuan/domain/content-diff/computation';
import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import { isWorkshopEntryResourceReference, materializeReplacement, type PatchReference } from '@daoyuan/domain/entry-content/resource';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { JSON_MISSING, jsonPointerSegments, readJsonPath } from '@daoyuan/schema/json-pointer';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';

import {
  WORKSHOP_ENTRY_DETAILS_LIMITS,
  type WorkshopAuthoringEntryDetails,
  type WorkshopEntryDetail,
  type WorkshopEntryDetailsRequest,
} from '@daoyuan/editor/authoring/domain';
import { workshopAuthoringCanonicalDocumentByteLength } from '@daoyuan/editor/domain/section-size';

import { draftEntryLabel, readDraftComparison } from './draft-diff';
import type { DraftEntryResolver } from './section-read-query';

type FieldValues = NonNullable<WorkshopEntryDetail['saved']>;

function fieldValues(entry: Pick<ReviewDiffEntryProjectionV1, 'type' | 'operation' | 'content'>, fields: readonly string[]): FieldValues {
  const { type, operation, content } = entry;
  const document = { type, operation: operation ?? 'add', content };
  return Object.fromEntries(fields.flatMap((field) => {
    const value = readJsonPath(document, jsonPointerSegments(field));
    return value === JSON_MISSING ? [] : [[field, value]];
  }));
}

const contains = (outer: string, inner: string) => inner === outer || inner.startsWith(`${outer}/`);

/** The requested fields whose baseline value the Draft no longer has. */
function changedFields(change: ReviewEntryDiffV1 | undefined, fields: readonly string[]): readonly string[] {
  if (change?.kind === 'removed') return fields;
  if (change?.kind !== 'changed') return [];
  return fields.filter((field) => change.fields.some(({ pointer }) => contains(field, pointer) || contains(pointer, field)));
}

/** Whether a field shows the edits of a replacement, which its uploaded resource holds. */
const readsEdits = (field: string) => ['/content/patch', '/content/textPatch'].some((edits) => contains(field, edits) || contains(edits, field));

/**
 * Compares the Draft's entries with the release it builds on and pages through
 * the requested ones, or through every changed one. The Draft and its baseline
 * are read once for the page. The edits of a replacement are read after the
 * transaction, and only for the entries of the page.
 */
export function readDraftEntryDetails(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  { entryIds, fields, offset }: WorkshopEntryDetailsRequest,
  resolve: DraftEntryResolver,
): Promise<(() => Promise<WorkshopAuthoringEntryDetails>) | null> {
  return runPromise(Effect.gen(function* () {
    const comparison = yield* readDraftComparison(transaction, actor, draftId);
    if (!comparison) return null;
    const { source, baseline, current } = comparison;
    const changes = new Map(createReviewEntryDiffs({ baseline, current }).map((change) => [change.entryId, change]));
    const saved = new Map(current.entries.map((entry) => [entry.entryId, entry]));
    const published = new Map(baseline?.entries.map((entry) => [entry.entryId, entry]));
    const selected = (entryIds ?? [...changes.keys()]).filter((entryId) => saved.has(entryId) || published.has(entryId));
    const withEdits = fields.some(readsEdits);

    const page: Readonly<{ detail: WorkshopEntryDetail; edits: PatchReference | null }>[] = [];
    let pageBytes = 0;
    for (const entryId of selected.slice(offset)) {
      const entry = saved.get(entryId);
      const before = published.get(entryId);
      const shown = (entry ?? before)!;
      const change = changes.get(entryId);
      const differing = changedFields(change, fields);
      const stored = source.draft.entries[entryId];
      const edits = withEdits && stored && isWorkshopReplacementEntry(stored) && isWorkshopEntryResourceReference(stored) ? stored : null;
      const detail: WorkshopEntryDetail = {
        entryId,
        type: shown.type,
        operation: shown.operation ?? 'add',
        label: stored ? draftEntryLabel(stored) : null,
        change: change ? projectReviewEntryChange(change) : null,
        ...(fields.length > 0 && entry ? { saved: fieldValues(entry, fields) } : {}),
        ...(differing.length > 0 && before ? { published: fieldValues(before, differing) } : {}),
      };
      pageBytes += workshopAuthoringCanonicalDocumentByteLength(detail) + (edits?.source.byteLength ?? 0);
      if (page.length > 0 && pageBytes > WORKSHOP_ENTRY_DETAILS_LIMITS.pageBytes) break;
      page.push({ detail, edits });
    }
    const nextOffset = offset + page.length;
    const resolver = resolve(source.packageRecordId);

    return () => runPromise(Effect.gen(function* () {
      const entries = yield* Effect.forEach(page, ({ detail, edits }) => (edits === null
        ? Effect.succeed(detail)
        : Effect.map(awaitPort(resolver.read(edits.source)), (resource): WorkshopEntryDetail => ({
          ...detail,
          saved: fieldValues({ ...edits, content: reviewReplacementContent(materializeReplacement(edits, resource)) }, fields),
        }))), { concurrency: 6 });
      return {
        draftId: source.draftId,
        revision: source.revision,
        baselineVersion: baseline?.package.version ?? null,
        total: selected.length,
        entries,
        nextOffset: nextOffset < selected.length ? nextOffset : null,
        missingEntryIds: (entryIds ?? []).filter((entryId) => !saved.has(entryId) && !published.has(entryId)),
      };
    }));
  }));
}
