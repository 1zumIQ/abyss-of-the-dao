import 'server-only';

import {
  createdNextVersionDraftSchemaV1,
  workshopDraftIdSchema,
  workshopPackageRecordIdSchema,
  workshopWorkItemIdSchema,
  WorkshopAuthoringError,
  type CreateNextVersionDraftCommandV1,
  type CreatedNextVersionDraft,
  type DeleteUnpublishedPackageCommandV1,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain/contracts';
import {
  deletedDraftAssetSchemaV1,
  renamedDraftAssetSchemaV1,
  type DeleteDraftAssetCommandV1,
  type DeleteDraftCoverCommandV1,
  type RenameDraftAssetCommandV1,
  type RenamedDraftAsset,
} from '@/modules/authoring/domain/asset-mutations';
import {
  updateDraftRelations,
  type UpdateDraftRelationsCommandV1,
} from '@/modules/authoring/domain/section-mutations';
import type { AuthoringDraftSliceAddressV2 } from '@/modules/content/domain/draft-slices';
import {
  hasWorkshopCapability,
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import { v7 as uuidV7 } from 'uuid';

import {
  unwrapWorkshopAuthoringPersistenceResult,
  type DeletedDraftAssetMutation,
  type DeletedUnpublishedPackageMutation,
  type PreparedDraftAssetReferenceRewrite,
  type PrivateImageGcHandoff,
  type WorkshopAuthoringPersistence,
} from './persistence';
import { workshopCreationCommandHash } from './creation-command';

export type WorkshopIdGenerator = () => string;
export type WorkshopClock = () => Date;

const RELATIONS_SLICE = [{ kind: 'relations', itemKey: '' }] as const satisfies
  readonly AuthoringDraftSliceAddressV2[];

function requirePackageAuthoringCapability(actor: WorkshopActor): void {
  if (
    hasWorkshopCapability(actor, 'edit_owned_mod')
    || hasWorkshopCapability(actor, 'manage_dlc')
  ) {
    return;
  }
  // Preserve the identity domain's stable banned/forbidden error mapping.
  requireWorkshopCapability(actor, 'edit_owned_mod');
}

export type WorkshopAuthoringService<Transaction> = Readonly<{
  createNextVersionDraft: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: CreateNextVersionDraftCommandV1,
  ) => Promise<CreatedNextVersionDraft>;
  updateRelations: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: UpdateDraftRelationsCommandV1,
  ) => Promise<SavedAuthoringDraft>;
  renameAsset: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: RenameDraftAssetCommandV1,
    references: PreparedDraftAssetReferenceRewrite,
  ) => Promise<RenamedDraftAsset>;
  deleteAsset: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: DeleteDraftAssetCommandV1,
    references: PreparedDraftAssetReferenceRewrite,
  ) => Promise<DeletedDraftAssetMutation>;
  deleteCover: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: DeleteDraftCoverCommandV1,
    references: PreparedDraftAssetReferenceRewrite,
  ) => Promise<DeletedDraftAssetMutation>;
  deleteUnpublishedPackage: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: DeleteUnpublishedPackageCommandV1,
  ) => Promise<DeletedUnpublishedPackageMutation>;
}>;

export type WorkshopAuthoringRelationCatalog<Transaction> = Readonly<{
  areAvailableTargets: (
    transaction: Transaction,
    targetIds: readonly string[],
  ) => Promise<boolean>;
}>;

const EMPTY_RELATION_CATALOG = Object.freeze({
  areAvailableTargets: async (_transaction: unknown, targetIds: readonly string[]) => (
    targetIds.length === 0
  ),
});

export function createWorkshopAuthoringService<Transaction>(
  persistence: WorkshopAuthoringPersistence<Transaction>,
  generateId: WorkshopIdGenerator = uuidV7,
  now: WorkshopClock = () => new Date(),
  relationCatalog: WorkshopAuthoringRelationCatalog<Transaction> = EMPTY_RELATION_CATALOG,
): WorkshopAuthoringService<Transaction> {
  async function schedulePrivateImageGcHandoffs(
    transaction: Transaction,
    handoffs: readonly PrivateImageGcHandoff[],
  ): Promise<readonly string[]> {
    if (handoffs.length === 0) return Object.freeze([]);
    return persistence.schedulePrivateImageGcHandoffs(
      transaction,
      handoffs.map(handoff => Object.freeze({
        ...handoff,
        outboxId: workshopPackageRecordIdSchema.parse(generateId()),
      })),
    );
  }
  return Object.freeze({
    async createNextVersionDraft(actor, transaction, command) {
      requirePackageAuthoringCapability(actor);
      const created = unwrapWorkshopAuthoringPersistenceResult(
        await persistence.createNextVersionDraft(
          transaction,
          {
            actor,
            packageRecordId: command.data.packageRecordId,
            clientRequestId: command.data.clientRequestId,
            creationCommandHash: workshopCreationCommandHash({
              kind: 'next_version',
              packageRecordId: command.data.packageRecordId,
            }),
            workItemId: workshopWorkItemIdSchema.parse(generateId()),
            draftId: workshopDraftIdSchema.parse(generateId()),
          },
        ),
      );
      return createdNextVersionDraftSchemaV1.parse(created);
    },

    async updateRelations(actor, transaction, command) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const targetIds = [...new Set([
        ...Object.keys(command.data.dependencies),
        ...Object.keys(command.data.conflicts),
      ])].sort();
      if (!await relationCatalog.areAvailableTargets(transaction, targetIds)) {
        throw new WorkshopAuthoringError(
          'RELATION_TARGET_UNAVAILABLE',
          'A requested Workshop relation target is unavailable',
        );
      }
      const mutation = unwrapWorkshopAuthoringPersistenceResult(
        await persistence.mutateDraft(transaction, {
          actor,
          draftId: command.data.draftId,
          expectedRevision: command.data.expectedRevision,
          reduce: (currentDraft) => ({
            draft: updateDraftRelations(currentDraft, command.data),
            changedSlices: RELATIONS_SLICE,
            identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
            result: null,
          }),
        }),
      );
      return mutation.savedDraft;
    },

    async renameAsset(actor, transaction, command, references) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const result = unwrapWorkshopAuthoringPersistenceResult(await persistence.mutateAsset(transaction, {
        actor,
        draftId: command.data.draftId,
        assetId: command.data.assetId,
        expectedRevision: command.data.expectedRevision,
        references,
        operation: { kind: 'rename', path: command.data.path },
      }));
      return renamedDraftAssetSchemaV1.parse(result);
    },

    async deleteAsset(actor, transaction, command, references) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const result = unwrapWorkshopAuthoringPersistenceResult(await persistence.mutateAsset(transaction, {
        actor,
        draftId: command.data.draftId,
        assetId: command.data.assetId,
        expectedRevision: command.data.expectedRevision,
        references,
        operation: { kind: 'delete' },
      }));
      return Object.freeze({
        response: deletedDraftAssetSchemaV1.parse(result),
        cleanupOutboxIds: await schedulePrivateImageGcHandoffs(
          transaction,
          result.gcHandoffs,
        ),
      });
    },

    async deleteCover(actor, transaction, command, references) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const result = unwrapWorkshopAuthoringPersistenceResult(await persistence.mutateAsset(transaction, {
        actor,
        draftId: command.data.draftId,
        assetId: command.data.assetId,
        expectedRevision: command.data.expectedRevision,
        references,
        operation: { kind: 'delete_cover' },
      }));
      return Object.freeze({
        response: deletedDraftAssetSchemaV1.parse(result),
        cleanupOutboxIds: await schedulePrivateImageGcHandoffs(
          transaction,
          result.gcHandoffs,
        ),
      });
    },

    async deleteUnpublishedPackage(actor, transaction, command) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const deleted = unwrapWorkshopAuthoringPersistenceResult(await persistence.deleteUnpublishedPackage(
        transaction,
        {
          actor,
          packageRecordId: command.data.packageRecordId,
          cleanupBatchId: workshopPackageRecordIdSchema.parse(generateId()),
          cleanupOutboxId: workshopPackageRecordIdSchema.parse(generateId()),
          requestedAt: now().toISOString(),
        },
      ));
      const gcOutboxIds = await schedulePrivateImageGcHandoffs(
        transaction,
        deleted.gcHandoffs,
      );
      return Object.freeze({
        response: deleted.response,
        cleanupOutboxIds: Object.freeze([
          ...(deleted.cleanupOutboxId === null ? [] : [deleted.cleanupOutboxId]),
          ...gcOutboxIds,
        ]),
      });
    },
  });
}
