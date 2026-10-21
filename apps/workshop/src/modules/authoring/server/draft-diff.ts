import 'server-only';

import {
  workshopDraftIdSchema,
  type WorkshopAuthoringDraftDiffReadModelV1,
} from '@/modules/authoring/domain';
import {
  packageNameFromId,
  publisherIdFromModPackageId,
} from '@/modules/content/domain';
import {
  createReviewDiffFromProjections,
  projectContentForReviewDiff,
  projectSubmissionForReviewDiff,
  reviewDiffProjectionSchemaV1,
  type ContentDiffBaselinePort,
  type ReviewDiffProjectionV1,
} from '@/modules/content-diff/server';
import type { WorkshopActor } from '@/modules/identity/domain';
import type {
  WorkshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/request-actor';

import {
  canReadWorkshopAuthoringCurrentDraft,
  type WorkshopAuthoringCurrentDraftSource,
  type WorkshopAuthoringCurrentDraftSourcePersistence,
} from './current-draft-source';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopAuthoringDraftDiffErrorCode =
  | 'DRAFT_DIFF_CURRENT_INVALID'
  | 'DRAFT_DIFF_BASELINE_INVALID';

export class WorkshopAuthoringDraftDiffError extends Error {
  constructor(readonly code: WorkshopAuthoringDraftDiffErrorCode, options?: ErrorOptions) {
    super(code === 'DRAFT_DIFF_CURRENT_INVALID'
      ? 'The current Workshop Draft cannot be projected for comparison'
      : 'The immutable Workshop release baseline cannot be projected for comparison', options);
    this.name = 'WorkshopAuthoringDraftDiffError';
  }
}

export type WorkshopAuthoringDraftDiffService<Transaction> = Readonly<{
  readDraftDiff(
    transaction: Transaction,
    actor: WorkshopActor,
    draftId: string,
  ): Promise<WorkshopAuthoringDraftDiffReadModelV1 | null>;
}>;

export type WorkshopAuthoringDraftDiffRequestService = Readonly<{
  getDraftDiff(
    request: Request,
    draftId: string,
    environment?: WorkshopEnvironment,
  ): Promise<WorkshopAuthoringDraftDiffReadModelV1 | null>;
}>;

function packageProjection(source: WorkshopAuthoringCurrentDraftSource) {
  const name = packageNameFromId(source.packageId);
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
        publisherId: publisherIdFromModPackageId(source.packageId),
        summary: source.draft.summary,
        tags: source.draft.tags,
      };
}

/** Drafts may be incomplete, so the projection schema is their comparison gate. */
function projectAuthoringDraftForReviewDiff(
  source: WorkshopAuthoringCurrentDraftSource,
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

export function createWorkshopAuthoringDraftDiffService<Transaction>(options: Readonly<{
  persistence: WorkshopAuthoringCurrentDraftSourcePersistence<Transaction>;
  baseline: ContentDiffBaselinePort<Transaction>;
}>): WorkshopAuthoringDraftDiffService<Transaction> {
  return Object.freeze({
    async readDraftDiff(transaction, actor, rawDraftId) {
      const draftId = workshopDraftIdSchema.parse(rawDraftId);
      const source = await options.persistence.readCurrentDraftSource(transaction, draftId);
      if (!source || !canReadWorkshopAuthoringCurrentDraft(actor, source)) return null;

      const current = projectAuthoringDraftForReviewDiff(source);
      let baseline = null;
      if (source.baseReleaseId !== null) {
        const persisted = await options.baseline.readBaseline(transaction, {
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
    },
  });
}

export function createWorkshopAuthoringDraftDiffRequestService<Transaction>(
  identity: WorkshopReadOnlyRequestIdentity<Transaction>,
  service: WorkshopAuthoringDraftDiffService<Transaction>,
): WorkshopAuthoringDraftDiffRequestService {
  return Object.freeze({
    async getDraftDiff(request, rawDraftId, environment) {
      const draftId = workshopDraftIdSchema.parse(rawDraftId);
      const outcome = await identity.withReadOnlyActor(
        request,
        (actor, transaction) => service.readDraftDiff(transaction, actor, draftId),
        environment,
      );
      return outcome?.result ?? null;
    },
  });
}
