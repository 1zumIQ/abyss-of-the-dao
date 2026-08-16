import 'server-only';

import {
  deleteDraftAssetCommandSchemaV1,
  deleteDraftCoverCommandSchemaV1,
  renameDraftAssetCommandSchemaV1,
  WorkshopAuthoringError,
  type AuthoringPackageListItem,
  type CreatedDraftEntry,
  type CreatedNextVersionDraft,
  type CreatedPackageDraft,
  type CreatedPortraitVariant,
  type DeletedDraftAsset,
  type DeletedUnpublishedPackage,
  type LoadedAuthoringDraft,
  type RenamedDraftAsset,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain';
import {
  ResourceReferenceRewriteError,
  rewriteDraftResourceReferences,
} from '@/modules/content/server';
import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server';
import { requireWorkshopCapability } from '@/modules/identity/domain';
import {
  commitWorkshopProfileMutation,
  type WorkshopRequestIdentity,
} from '@/modules/identity/server';
import { findPostgresError } from '@/platform/database/server';

import type {
  DeletedDraftAssetMutation,
  DeletedUnpublishedPackageMutation,
} from './persistence';
import type { WorkshopAuthoringService } from './service';

const PACKAGE_SLUG_CONSTRAINTS = Object.freeze([
  'workshop_packages_package_id_unique',
  'workshop_packages_mod_owner_slug_unique',
  'workshop_packages_dlc_slug_unique',
]);

export type WorkshopAuthoringRequestService = Readonly<{
  createMod: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CreatedPackageDraft>;
  createDlc: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CreatedPackageDraft>;
  createNextVersionDraft: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CreatedNextVersionDraft>;
  getDraft: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<LoadedAuthoringDraft>;
  listPackages: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<readonly AuthoringPackageListItem[]>;
  saveDraft: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  updateBasic: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  updateRelations: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  updateReadme: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  createStyle: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  updateStyle: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  deleteStyle: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  reorderStyles: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  createEntry: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CreatedDraftEntry>;
  updateEntry: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  convertEntry: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  deleteEntry: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  reorderEntries: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  createPortraitVariant: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CreatedPortraitVariant>;
  deletePortraitVariant: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  renameAsset: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<RenamedDraftAsset>;
  deleteAsset: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<DeletedDraftAsset>;
  deleteCover: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<DeletedDraftAsset>;
  deleteUnpublishedPackage: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<DeletedUnpublishedPackage>;
}>;

function mapRequestMutationError(error: unknown): never {
  if (findPostgresError(error, { code: '23505', constraint: PACKAGE_SLUG_CONSTRAINTS })) {
    throw new WorkshopAuthoringError(
      'PACKAGE_SLUG_CONFLICT',
      'The Workshop package slug is already in use',
    );
  }
  throw error;
}

export function createWorkshopAuthoringRequestService<Transaction>(
  requestIdentity: WorkshopRequestIdentity<Transaction>,
  authoring: WorkshopAuthoringService<Transaction>,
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
  async function withMutation<Result>(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> | undefined,
    operation: Parameters<WorkshopRequestIdentity<Transaction>['withMutationActor']>[1],
  ): Promise<Result> {
    try {
      const outcome = await requestIdentity.withMutationActor(request, operation, environment);
      return outcome.result as Result;
    } catch (error) {
      return mapRequestMutationError(error);
    }
  }

  async function loadDraftForAssetMutation(
    request: Request,
    draftId: string,
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): Promise<LoadedAuthoringDraft> {
    const command = { schemaVersion: 1 as const, data: { draftId } };
    const outcome = await requestIdentity.withExistingActor(
      request,
      (actor, transaction) => {
        requireWorkshopCapability(actor, 'edit_owned_mod');
        return authoring.getDraft(actor, transaction, command);
      },
      environment,
    );
    if (outcome) return outcome.result;
    // Preserve mutation authentication semantics: no session is 401, while a verified identity
    // with no owning Draft rolls back lazy profile creation and resolves to DRAFT_NOT_FOUND.
    return withMutation<LoadedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.getDraft(actor, transaction, command),
      ),
    );
  }

  function prepareAssetReferences(
    loaded: LoadedAuthoringDraft,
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
        readme: loaded.draft.readme,
        styles: loaded.draft.styles,
      };
    }
    try {
      const rewritten = rewriteDraftResourceReferences({
        readme: loaded.draft.readme,
        styles: loaded.draft.styles,
        styleOrder: loaded.draft.ordering.styleOrder,
      }, {
        fromPath: asset.path,
        toPath: input.toPath,
      });
      return {
        sourcePath: asset.path,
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
    createMod: (request, command, environment) => withMutation<CreatedPackageDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.createMod(actor, transaction, command),
      ),
    ),
    createDlc: (request, command, environment) => withMutation<CreatedPackageDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.createDlc(actor, transaction, command),
      ),
    ),
    createNextVersionDraft: (
      request,
      command,
      environment,
    ) => withMutation<CreatedNextVersionDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.createNextVersionDraft(actor, transaction, command),
      ),
    ),

    async getDraft(request, command, environment) {
      const outcome = await requestIdentity.withExistingActor(
        request,
        (actor, transaction) => authoring.getDraft(actor, transaction, command),
        environment,
      );
      if (!outcome) {
        throw new WorkshopAuthoringError(
          'DRAFT_NOT_FOUND',
          'The requested Workshop draft does not exist',
        );
      }
      return outcome.result;
    },

    async listPackages(request, command, environment) {
      const outcome = await requestIdentity.withExistingActor(
        request,
        (actor, transaction) => authoring.listPackages(actor, transaction, command),
        environment,
      );
      return outcome?.result ?? Object.freeze([]);
    },

    saveDraft: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.saveDraft(actor, transaction, command),
      ),
    ),
    updateBasic: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.updateBasic(actor, transaction, command),
      ),
    ),
    updateRelations: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.updateRelations(actor, transaction, command),
      ),
    ),
    updateReadme: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.updateReadme(actor, transaction, command),
      ),
    ),
    createStyle: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.createStyle(actor, transaction, command),
      ),
    ),
    updateStyle: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.updateStyle(actor, transaction, command),
      ),
    ),
    deleteStyle: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.deleteStyle(actor, transaction, command),
      ),
    ),
    reorderStyles: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.reorderStyles(actor, transaction, command),
      ),
    ),
    createEntry: (request, command, environment) => withMutation<CreatedDraftEntry>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.createEntry(actor, transaction, command),
      ),
    ),
    updateEntry: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.updateEntry(actor, transaction, command),
      ),
    ),
    convertEntry: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.convertEntry(actor, transaction, command),
      ),
    ),
    deleteEntry: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.deleteEntry(actor, transaction, command),
      ),
    ),
    reorderEntries: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.reorderEntries(actor, transaction, command),
      ),
    ),
    createPortraitVariant: (
      request,
      command,
      environment,
    ) => withMutation<CreatedPortraitVariant>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.createPortraitVariant(actor, transaction, command),
      ),
    ),
    deletePortraitVariant: (
      request,
      command,
      environment,
    ) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.deletePortraitVariant(actor, transaction, command),
      ),
    ),
    async renameAsset(request, rawCommand, environment) {
      const command = renameDraftAssetCommandSchemaV1.parse(rawCommand);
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
      return withMutation<RenamedDraftAsset>(
        request,
        environment,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await authoring.renameAsset(actor, transaction, command, references),
        ),
      );
    },
    async deleteAsset(request, rawCommand, environment) {
      const command = deleteDraftAssetCommandSchemaV1.parse(rawCommand);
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
      const mutation = await withMutation<DeletedDraftAssetMutation>(
        request,
        environment,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await authoring.deleteAsset(actor, transaction, command, references),
        ),
      );
      deferCommittedCleanupOutboxes(mutation.cleanupOutboxIds, environment);
      return mutation.response;
    },
    async deleteCover(request, rawCommand, environment) {
      const command = deleteDraftCoverCommandSchemaV1.parse(rawCommand);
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
      const mutation = await withMutation<DeletedDraftAssetMutation>(
        request,
        environment,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await authoring.deleteCover(actor, transaction, command, references),
        ),
      );
      deferCommittedCleanupOutboxes(mutation.cleanupOutboxIds, environment);
      return mutation.response;
    },
    async deleteUnpublishedPackage(
      request,
      command,
      environment,
    ) {
      const mutation = await withMutation<DeletedUnpublishedPackageMutation>(
        request,
        environment,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await authoring.deleteUnpublishedPackage(actor, transaction, command),
        ),
      );
      deferCommittedCleanupOutboxes(mutation.cleanupOutboxIds, environment);
      return mutation.response;
    },
  });
}
