import 'server-only';

import { projectReviewEntryChange } from '@daoyuan/domain/content-diff';
import {
  createReviewEntryDiffs,
  reviewReplacementContent,
  type ReviewDiffEntryProjectionV1,
} from '@daoyuan/domain/content-diff/computation';
import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import { isWorkshopEntryResourceReference, materializeReplacement, type PatchReference } from '@daoyuan/domain/entry-content/resource';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';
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

import type { CurrentDraftSource } from './current-draft-source';
import { draftEntryLabel, readDraftComparison } from './draft-diff';
import type { DraftEntryResolver } from './section-read-query';

type EntrySummary = Omit<WorkshopEntryDetail, 'saved' | 'published'>;
type FieldValues = NonNullable<WorkshopEntryDetail['saved']>;
type EntryContent = Pick<ReviewDiffEntryProjectionV1, 'type' | 'operation' | 'content'>;
/** An entry as comparisons show it, with the reference to its edits when a field asks for them. */
type EntrySide = Readonly<{ entry: EntryContent; edits: PatchReference | null }>;

function fieldValues({ type, operation, content }: EntryContent, fields: readonly string[]): FieldValues {
  const document = { type, operation: operation ?? 'add', content };
  return Object.fromEntries(fields.flatMap((field) => {
    const value = readJsonPath(document, jsonPointerSegments(field));
    return value === JSON_MISSING ? [] : [[field, value]];
  }));
}

/** The requested fields of the saved entry, and those that the baseline has with another value. */
function comparedValues(
  saved: EntryContent | undefined,
  published: EntryContent | undefined,
  fields: readonly string[],
): Pick<WorkshopEntryDetail, 'saved' | 'published'> {
  if (fields.length === 0) return {};
  const values = saved && fieldValues(saved, fields);
  const differing = Object.entries(published ? fieldValues(published, fields) : {})
    .filter(([field, value]) => !safeCanonicalJsonEquals(value, values?.[field]));
  return {
    ...(values ? { saved: values } : {}),
    ...(differing.length > 0 ? { published: Object.fromEntries(differing) } : {}),
  };
}

const contains = (outer: string, inner: string) => inner === outer || inner.startsWith(`${outer}/`);

/** Whether a field shows the edits of a replacement, which its uploaded resource holds. */
const readsEdits = (field: string) => ['/content/patch', '/content/textPatch'].some((edits) => contains(field, edits) || contains(edits, field));

/**
 * Compares the Draft's entries with the release it builds on and pages through
 * the requested ones, or through every changed one. The Draft and its baseline
 * are read once for the page. The edits of replacements, saved and published,
 * are read after the transaction, and only for the entries of the page.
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
    const { source, release, baseline, current } = comparison;
    const changes = new Map(createReviewEntryDiffs({ baseline, current }).map((change) => [change.entryId, change]));
    const saved = new Map(current.entries.map((entry) => [entry.entryId, entry]));
    const published = new Map(baseline?.entries.map((entry) => [entry.entryId, entry]));
    const selected = (entryIds ?? [...changes.keys()]).filter((entryId) => saved.has(entryId) || published.has(entryId));
    const withEdits = fields.some(readsEdits);

    const side = (
      entry: EntryContent | undefined,
      stored: CurrentDraftSource['draft']['entries'][string] | StoredSubmissionContentData['entries'][string] | undefined,
    ): EntrySide | undefined => entry && {
      entry,
      edits: withEdits && stored && isWorkshopReplacementEntry(stored) && isWorkshopEntryResourceReference(stored) ? stored : null,
    };

    const page: Readonly<{ summary: EntrySummary; saved?: EntrySide; published?: EntrySide }>[] = [];
    let pageBytes = 0;
    for (const entryId of selected.slice(offset)) {
      const shown = (saved.get(entryId) ?? published.get(entryId))!;
      const change = changes.get(entryId);
      const stored = source.draft.entries[entryId];
      const summary: EntrySummary = {
        entryId,
        type: shown.type,
        operation: shown.operation ?? 'add',
        label: stored ? draftEntryLabel(stored) : null,
        change: change ? projectReviewEntryChange(change) : null,
      };
      const draftSide = side(saved.get(entryId), stored);
      const releaseSide = change && side(published.get(entryId), release?.entries[entryId]);
      pageBytes += workshopAuthoringCanonicalDocumentByteLength({ ...summary, ...comparedValues(draftSide?.entry, releaseSide?.entry, fields) })
        + (draftSide?.edits?.source.byteLength ?? 0) + (releaseSide?.edits?.source.byteLength ?? 0);
      if (page.length > 0 && pageBytes > WORKSHOP_ENTRY_DETAILS_LIMITS.pageBytes) break;
      page.push({ summary, saved: draftSide, published: releaseSide });
    }
    const nextOffset = offset + page.length;
    const resolver = resolve(source.packageRecordId);

    return () => runPromise(Effect.gen(function* () {
      const open = (entrySide?: EntrySide) => {
        if (!entrySide?.edits) return Effect.succeed(entrySide?.entry);
        const { entry, edits } = entrySide;
        return Effect.map(awaitPort(resolver.read(edits.source)), (resource): EntryContent => ({
          ...entry, content: reviewReplacementContent(materializeReplacement(edits, resource)),
        }));
      };
      const entries = yield* Effect.forEach(page, (entry) => Effect.gen(function* () {
        return { ...entry.summary, ...comparedValues(yield* open(entry.saved), yield* open(entry.published), fields) };
      }), { concurrency: 6 });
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
