import 'server-only';

import {
  workshopAuthoringDraftDiffReadModelSchemaV1,
  workshopDraftIdSchema,
  type WorkshopAuthoringDraftDiffReadModelV1,
} from '@/modules/authoring/domain';
import {
  createReviewDiffFromProjections,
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
} from './current-draft-source';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopAuthoringDraftDiffErrorCode =
  | 'DRAFT_DIFF_CURRENT_INVALID'
  | 'DRAFT_DIFF_BASELINE_INVALID';

export class WorkshopAuthoringDraftDiffError extends Error {
  constructor(readonly code: WorkshopAuthoringDraftDiffErrorCode) {
    super(code === 'DRAFT_DIFF_CURRENT_INVALID'
      ? 'The current Workshop Draft cannot be projected for comparison'
      : 'The immutable Workshop release baseline cannot be projected for comparison');
    this.name = 'WorkshopAuthoringDraftDiffError';
  }
}

export type WorkshopAuthoringDraftDiffSource = WorkshopAuthoringCurrentDraftSource;

export interface WorkshopAuthoringDraftDiffPersistence<Transaction> {
  readDraftDiffSource(
    transaction: Transaction,
    draftId: string,
  ): Promise<WorkshopAuthoringDraftDiffSource | null>;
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

function compareBinaryText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function packageProjection(source: WorkshopAuthoringDraftDiffSource) {
  const name = source.packageId.slice(source.packageType === 'dlc' ? 'dlc:'.length : 'mod:'.length);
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
        publisherId: name.split('.', 1)[0] ?? '',
        summary: source.draft.summary,
        tags: source.draft.tags,
      };
}

function relationProjection(
  relations: Readonly<Record<string, string>>,
  relation: 'dependency' | 'conflict',
) {
  return Object.entries(relations)
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([targetId, range]) => ({
      relationId: `${relation}:${targetId}`,
      relation,
      targetId,
      range,
    }));
}

export function projectAuthoringDraftForReviewDiff(
  source: WorkshopAuthoringDraftDiffSource,
): ReviewDiffProjectionV1 {
  const regexIds = new Set(source.draft.ordering.regexOrder);
  const orderedEntryIds = [
    ...source.draft.ordering.worldbookOrder,
    ...source.draft.ordering.regexOrder,
  ];
  return reviewDiffProjectionSchemaV1.parse({
    package: packageProjection(source),
    openingPresets: source.draft.openingPresets,
    openingPresetOrder: source.draft.ordering.openingPresetOrder,
    relations: [
      ...relationProjection(source.draft.dependencies, 'dependency'),
      ...relationProjection(source.draft.conflicts, 'conflict'),
    ],
    entries: orderedEntryIds.map((entryId, order) => {
      const entry = source.draft.entries[entryId];
      if (!entry) throw new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_CURRENT_INVALID');
      return {
        entryId,
        type: entry.type,
        content: entry.content,
        orderGroup: regexIds.has(entryId) ? 'regex' : 'worldbook',
        order,
      };
    }),
    assets: Object.entries(source.draft.assets)
      .sort(([left], [right]) => compareBinaryText(left, right))
      .map(([assetId, asset]) => ({
        assetId,
        label: asset.label,
        path: asset.path,
        blobId: asset.blobId,
      })),
    readme: source.draft.readme,
    styles: source.draft.ordering.styleOrder.map((path, order) => {
      const content = source.draft.styles[path];
      if (content === undefined) {
        throw new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_CURRENT_INVALID');
      }
      return { path, content, order };
    }),
  });
}

export function createWorkshopAuthoringDraftDiffService<Transaction>(options: Readonly<{
  persistence: WorkshopAuthoringDraftDiffPersistence<Transaction>;
  baseline: ContentDiffBaselinePort<Transaction>;
}>): WorkshopAuthoringDraftDiffService<Transaction> {
  return Object.freeze({
    async readDraftDiff(transaction, actor, rawDraftId) {
      const draftId = workshopDraftIdSchema.parse(rawDraftId);
      const source = await options.persistence.readDraftDiffSource(transaction, draftId);
      if (!source || !canReadWorkshopAuthoringCurrentDraft(actor, source)) return null;

      let current: ReviewDiffProjectionV1;
      try {
        current = projectAuthoringDraftForReviewDiff(source);
      } catch (error) {
        if (error instanceof WorkshopAuthoringDraftDiffError) throw error;
        throw new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_CURRENT_INVALID');
      }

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
        } catch {
          throw new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_BASELINE_INVALID');
        }
      }

      return workshopAuthoringDraftDiffReadModelSchemaV1.parse({
        draftId: source.draftId,
        revision: source.revision,
        baseReleaseId: source.baseReleaseId,
        diff: createReviewDiffFromProjections({ baseline, current }),
      });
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
