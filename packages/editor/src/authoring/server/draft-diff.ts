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
} from '@daoyuan/review/content-diff';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { createDrizzleWorkshopContentDiffBaselinePort } from '@daoyuan/review/content-diff/drizzle-baseline';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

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

const baselines = createDrizzleWorkshopContentDiffBaselinePort();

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

export async function readDraftDiff(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  rawDraftId: string,
): Promise<WorkshopAuthoringDraftDiffReadModelV1 | null> {
  const draftId = workshopDraftIdSchema.parse(rawDraftId);
  const source = await readCurrentDraftSource(transaction, draftId);
  if (!source || !canReadCurrentDraft(actor, source)) return null;

  const current = projectAuthoringDraftForReviewDiff(source);
  let baseline = null;
  if (source.baseReleaseId !== null) {
    const persisted = await baselines.readBaseline(transaction, {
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
}
