import 'server-only';

import {
  WorkshopAuthoringError,
  type CreateNextVersionDraftCommandV1,
  type CreatedNextVersionDraft,
  type DeleteUnpublishedPackageCommandV1,
  type DeletedUnpublishedPackage,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain/contracts';
import type {
  DeleteDraftAssetCommandV1,
  DeleteDraftCoverCommandV1,
  DeletedDraftAsset,
  RenameDraftAssetCommandV1,
  RenamedDraftAsset,
} from '@/modules/authoring/domain/asset-mutations';
import type {
  UpdateDraftRelationsCommandV1,
} from '@/modules/authoring/domain/section-mutations';
import {
  rewriteDraftResourceReferences,
} from '@/modules/content/server/resource-references/draft';
import { ResourceReferenceRewriteError } from '@/modules/content/server/resource-references/contracts';
import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  commitWorkshopProfileMutation,
} from '@/modules/identity/server/profile-persistence';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';

import type {
  DeletedDraftAssetMutation,
  DeletedUnpublishedPackageMutation,
} from './persistence';
import {
  canReadWorkshopAuthoringCurrentDraft,
  WorkshopAuthoringCurrentDraftSourceIntegrityError,
  type WorkshopAuthoringCurrentDraftSource,
  type WorkshopAuthoringCurrentDraftSourcePersistence,
} from './current-draft-source';
import type { WorkshopAuthoringService } from './service';

export type WorkshopAuthoringRequestService = Readonly<{
  createNextVersionDraft: (
    request: Request,
    command: CreateNextVersionDraftCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CreatedNextVersionDraft>;
  updateRelations: (
    request: Request,
    command: UpdateDraftRelationsCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  renameAsset: (
    request: Request,
    command: RenameDraftAssetCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<RenamedDraftAsset>;
  deleteAsset: (
    request: Request,
    command: DeleteDraftAssetCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<DeletedDraftAsset>;
  deleteCover: (
    request: Request,
    command: DeleteDraftCoverCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<DeletedDraftAsset>;
  deleteUnpublishedPackage: (
    request: Request,
    command: DeleteUnpublishedPackageCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<DeletedUnpublishedPackage>;
}>;

export function createWorkshopAuthoringRequestService<Transaction>(
  requestIdentity: WorkshopRequestIdentity<Transaction>,
  authoring: WorkshopAuthoringService<Transaction>,
  currentDraftSource: WorkshopAuthoringCurrentDraftSourcePersistence<Transaction>,
  deferCleanupOutbox: (
    outboxId: string,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => void = deferWorkshopCleanupOutbox,
): WorkshopAuthoringRequestService {
  function deferCommittedCleanupOutboxes(
    outboxIds: readonly string[],
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): void {
    for (const outboxId of outboxIds) {
      try {
        deferCleanupOutbox(outboxId, environment ?? process.env);
      } catch {
        // A committed domain mutation remains successful if request-side publishing is unavailable.
      }
    }
  }
  async function loadDraftForAssetMutation(
    request: Request,
    draftId: string,
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): Promise<WorkshopAuthoringCurrentDraftSource> {
    async function readVisibleDraft(
      actor: WorkshopActor,
      transaction: Transaction,
    ): Promise<WorkshopAuthoringCurrentDraftSource> {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      let source: WorkshopAuthoringCurrentDraftSource | null;
      try {
        source = await currentDraftSource.readCurrentDraftSource(transaction, draftId);
      } catch (error) {
        if (error instanceof WorkshopAuthoringCurrentDraftSourceIntegrityError) {
          throw new WorkshopAuthoringError(
            'DRAFT_DATA_INVALID',
            'The persisted Workshop draft is invalid',
          );
        }
        throw error;
      }
      if (!source || !canReadWorkshopAuthoringCurrentDraft(actor, source)) {
        throw new WorkshopAuthoringError(
          'DRAFT_NOT_FOUND',
          'The requested Workshop draft does not exist',
        );
      }
      return source;
    }

    const outcome = await requestIdentity.withExistingActor(
      request,
      readVisibleDraft,
      environment,
    );
    if (outcome) return outcome.result;
    // Preserve mutation authentication semantics: no session is 401, while a verified identity
    // with no owning Draft rolls back lazy profile creation and resolves to DRAFT_NOT_FOUND.
    const mutationOutcome = await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await readVisibleDraft(actor, transaction),
      ),
      environment,
    );
    return mutationOutcome.result;
  }

  function prepareAssetReferences(
    loaded: WorkshopAuthoringCurrentDraftSource,
    input: Readonly<{
      assetId: string;
      expectedRevision: number;
      toPath: string | null;
    }>,
  ) {
    if (loaded.revision !== input.expectedRevision) {
      throw new WorkshopAuthoringError(
        'DRAFT_REVISION_CONFLICT',
        'The Workshop draft revision is stale',
      );
    }
    const asset = loaded.draft.assets[input.assetId];
    if (!asset) {
      throw new WorkshopAuthoringError('ASSET_NOT_FOUND', 'The Draft asset does not exist');
    }
    if (
      input.toPath !== null
      && Object.entries(loaded.draft.assets).some(
        ([candidateId, candidate]) => (
          candidateId !== input.assetId && candidate.path === input.toPath
        ),
      )
    ) {
      throw new WorkshopAuthoringError(
        'ASSET_PATH_CONFLICT',
        'The Draft asset path is already in use',
      );
    }
    if (input.toPath === asset.path) {
      return {
        sourcePath: asset.path,
        entryContents: Object.fromEntries(
          Object.entries(loaded.draft.entries).flatMap(([entryId, entry]) => (
            entry.type === 'regex' ? [] : [[entryId, entry.content.worldbook.content]]
          )),
        ),
        readme: loaded.draft.readme,
        styles: loaded.draft.styles,
      };
    }
    try {
      const rewritten = rewriteDraftResourceReferences({
        entries: loaded.draft.entries,
        readme: loaded.draft.readme,
        styles: loaded.draft.styles,
        styleOrder: loaded.draft.ordering.styleOrder,
      }, {
        fromPath: asset.path,
        toPath: input.toPath,
      });
      return {
        sourcePath: asset.path,
        entryContents: rewritten.entryContents,
        readme: rewritten.readme,
        styles: rewritten.styles,
      };
    } catch (error) {
      if (error instanceof ResourceReferenceRewriteError) {
        throw new WorkshopAuthoringError(
          'ASSET_REFERENCE_PARSE_FAILED',
          'The Draft asset references could not be parsed safely',
        );
      }
      throw error;
    }
  }

  return Object.freeze({
    async createNextVersionDraft(
      request,
      command,
      environment,
    ) {
      const outcome = await requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.createNextVersionDraft(actor, transaction, command),
        ),
        environment,
      );
      return outcome.result;
    },

    async updateRelations(request, command, environment) {
      const outcome = await requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await authoring.updateRelations(actor, transaction, command),
        ),
        environment,
      );
      return outcome.result;
    },
    async renameAsset(request, command, environment) {
      const loaded = await loadDraftForAssetMutation(
        request,
        command.data.draftId,
        environment,
      );
      const references = prepareAssetReferences(loaded, {
        assetId: command.data.assetId,
        expectedRevision: command.data.expectedRevision,
        toPath: command.data.path,
      });
      const outcome = await requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await authoring.renameAsset(actor, transaction, command, references),
        ),
        environment,
      );
      return outcome.result;
    },
    async deleteAsset(request, command, environment) {
      const loaded = await loadDraftForAssetMutation(
        request,
        command.data.draftId,
        environment,
      );
      const references = prepareAssetReferences(loaded, {
        assetId: command.data.assetId,
        expectedRevision: command.data.expectedRevision,
        toPath: null,
      });
      const outcome = await requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await authoring.deleteAsset(actor, transaction, command, references),
        ),
        environment,
      );
      const mutation: DeletedDraftAssetMutation = outcome.result;
      deferCommittedCleanupOutboxes(mutation.cleanupOutboxIds, environment);
      return mutation.response;
    },
    async deleteCover(request, command, environment) {
      const loaded = await loadDraftForAssetMutation(
        request,
        command.data.draftId,
        environment,
      );
      const references = prepareAssetReferences(loaded, {
        assetId: command.data.assetId,
        expectedRevision: command.data.expectedRevision,
        toPath: null,
      });
      const outcome = await requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await authoring.deleteCover(actor, transaction, command, references),
        ),
        environment,
      );
      const mutation: DeletedDraftAssetMutation = outcome.result;
      deferCommittedCleanupOutboxes(mutation.cleanupOutboxIds, environment);
      return mutation.response;
    },
    async deleteUnpublishedPackage(
      request,
      command,
      environment,
    ) {
      const outcome = await requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await authoring.deleteUnpublishedPackage(actor, transaction, command),
        ),
        environment,
      );
      const mutation: DeletedUnpublishedPackageMutation = outcome.result;
      deferCommittedCleanupOutboxes(mutation.cleanupOutboxIds, environment);
      return mutation.response;
    },
  });
}
