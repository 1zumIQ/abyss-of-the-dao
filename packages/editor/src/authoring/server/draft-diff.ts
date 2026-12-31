import 'server-only';

import { draftPackageIdentity, type StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import { isWorkshopReplacementEntry, workshopEntryLabel } from '@daoyuan/domain/entry-content/facts';
import { ENTRY_LIST_LABEL_LENGTH } from '@daoyuan/editor/domain/kinds';
import { truncateCodePoints } from '@daoyuan/schema/text';
import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  workshopDraftIdSchema,
} from '@daoyuan/editor/domain/contracts';
import {
  type WorkshopAuthoringDraftDiffReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import {
  createReviewDiffFromProjections,
  projectContentForReviewDiff,
  projectSubmissionForReviewDiff,
  reviewDiffProjectionSchemaV1,
  type ReviewDiffProjectionV1,
} from '@daoyuan/domain/content-diff/computation';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import { readReleaseDiffBaseline } from '@daoyuan/validation/server/release-baseline';
import {
  canReadCurrentDraft,
  readCurrentDraftSource,
  type CurrentDraftSource,
} from './current-draft-source';

type WorkshopAuthoringDraftDiffErrorCode =
  | 'DRAFT_DIFF_CURRENT_INVALID'
  | 'DRAFT_DIFF_BASELINE_INVALID';

export class WorkshopAuthoringDraftDiffError extends Error {
  constructor(readonly code: WorkshopAuthoringDraftDiffErrorCode, options?: ErrorOptions) {
    super(code === 'DRAFT_DIFF_CURRENT_INVALID'
      ? 'The current Workshop Draft cannot be projected for comparison'
      : 'The immutable Workshop release baseline cannot be projected for comparison', options);
    this.name = 'WorkshopAuthoringDraftDiffError';
    if (code === 'DRAFT_DIFF_CURRENT_INVALID') markExpectedRejection(this);
  }
}

/** Drafts may be incomplete, so the projection schema is their comparison gate. */
function projectAuthoringDraftForReviewDiff(
  source: CurrentDraftSource,
): ReviewDiffProjectionV1 {
  try {
    return reviewDiffProjectionSchemaV1.parse({
      package: { ...draftPackageIdentity(source), summary: source.draft.summary, tags: source.draft.tags },
      ...projectContentForReviewDiff(source.draft),
    });
  } catch (cause) {
    throw new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_CURRENT_INVALID', { cause });
  }
}

/** The verified content of the release a Draft builds on, or null before the first one. */
export const readDraftBaseline = Effect.fn('editor.read-draft-baseline')(function* (
  transaction: WorkshopDatabaseTransaction,
  { packageRecordId, baseReleaseId }: Pick<CurrentDraftSource, 'packageRecordId' | 'baseReleaseId'>,
) {
  if (baseReleaseId === null) return null;
  const persisted = yield* readReleaseDiffBaseline(transaction, { packageRecordId, baseReleaseId });
  if (persisted === null) throw new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_BASELINE_INVALID');
  return persisted.content;
});

/** A Draft the actor may read beside the release it builds on, which is null before the first one. */
export const readDraftComparison = Effect.fn('editor.read-draft-comparison')(function* (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  rawDraftId: string,
): Effect.fn.Return<Readonly<{
  source: CurrentDraftSource;
  release: StoredSubmissionContentData | null;
  baseline: ReviewDiffProjectionV1 | null;
  current: ReviewDiffProjectionV1;
}> | null, unknown> {
  const source = yield* readCurrentDraftSource(transaction, workshopDraftIdSchema.parse(rawDraftId));
  if (!source || !canReadCurrentDraft(actor, source)) return null;

  const current = projectAuthoringDraftForReviewDiff(source);
  const release = yield* readDraftBaseline(transaction, source);
  try {
    return { source, release, baseline: release && projectSubmissionForReviewDiff(release), current };
  } catch (cause) {
    throw new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_BASELINE_INVALID', { cause });
  }
});

/** What a comparison calls a Draft entry: its own name, or the target it replaces. */
export function draftEntryLabel(entry: CurrentDraftSource['draft']['entries'][string]): string {
  return isWorkshopReplacementEntry(entry)
    ? entry.target.entryId
    : truncateCodePoints(workshopEntryLabel(entry), ENTRY_LIST_LABEL_LENGTH);
}

export function readDraftDiff(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  rawDraftId: string,
): Promise<WorkshopAuthoringDraftDiffReadModelV1 | null> {
  return runPromise(Effect.gen(function* () {
    const comparison = yield* readDraftComparison(transaction, actor, rawDraftId);
    if (!comparison) return null;
    const { source, baseline, current } = comparison;
    return {
      draftId: source.draftId,
      revision: source.revision,
      baseReleaseId: source.baseReleaseId,
      diff: createReviewDiffFromProjections({ baseline, current }),
      entryLabel(entryId) {
        const entry = source.draft.entries[entryId];
        return entry && draftEntryLabel(entry);
      },
    };
  }));
}
