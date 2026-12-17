import 'server-only';

import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  workshopDraftIdSchema,
} from '@daoyuan/editor/domain/contracts';
import {
  type WorkshopAuthoringDraftDiffReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import {
  workshopPackageNameOf,
  workshopPublisherIdOf,
} from '@daoyuan/content/workshop-identity';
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

function packageProjection(source: CurrentDraftSource) {
  const name = workshopPackageNameOf(source.packageId);
  return source.packageType === 'dlc'
    ? {
        type: 'dlc' as const,
        id: source.packageId,
        name,
        version: source.draft.version,
        displayName: source.draft.displayName,
        summary: source.draft.summary,
        tags: source.draft.tags,
      }
    : {
        type: 'mod' as const,
        id: source.packageId,
        name,
        version: source.draft.version,
        displayName: source.draft.displayName,
        publisherId: workshopPublisherIdOf(source.packageId),
        summary: source.draft.summary,
        tags: source.draft.tags,
      };
}

/** Drafts may be incomplete, so the projection schema is their comparison gate. */
function projectAuthoringDraftForReviewDiff(
  source: CurrentDraftSource,
): ReviewDiffProjectionV1 {
  try {
    return reviewDiffProjectionSchemaV1.parse({
      package: packageProjection(source),
      ...projectContentForReviewDiff(source.draft),
    });
  } catch (cause) {
    throw new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_CURRENT_INVALID', { cause });
  }
}

export function readDraftDiff(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  rawDraftId: string,
): Promise<WorkshopAuthoringDraftDiffReadModelV1 | null> {
  return runPromise(Effect.gen(function* () {
    const draftId = workshopDraftIdSchema.parse(rawDraftId);
    const source = yield* readCurrentDraftSource(transaction, draftId);
    if (!source || !canReadCurrentDraft(actor, source)) return null;

    const current = projectAuthoringDraftForReviewDiff(source);
    let baseline = null;
    if (source.baseReleaseId !== null) {
      const persisted = yield* readReleaseDiffBaseline(transaction, {
        packageRecordId: source.packageRecordId,
        baseReleaseId: source.baseReleaseId,
      });
      if (persisted === null) {
        throw new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_BASELINE_INVALID');
      }
      try {
        baseline = projectSubmissionForReviewDiff(persisted);
      } catch (cause) {
        throw new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_BASELINE_INVALID', { cause });
      }
    }

    return {
      draftId: source.draftId,
      revision: source.revision,
      baseReleaseId: source.baseReleaseId,
      diff: createReviewDiffFromProjections({ baseline, current }),
    };
  }));
}
