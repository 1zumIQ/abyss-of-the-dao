import 'server-only';

import {
  createBlankAuthoringDraft,
  convertDraftEntry,
  convertDraftEntryCommandSchemaV1,
  createNextVersionDraftCommandSchemaV1,
  createDraftEntry,
  createDraftEntryCommandSchemaV1,
  createPackageDraftCommandSchemaV1,
  createDraftStyle,
  createDraftStyleCommandSchemaV1,
  createdDraftEntrySchemaV1,
  createdNextVersionDraftSchemaV1,
  deleteDraftAssetCommandSchemaV1,
  deleteDraftCoverCommandSchemaV1,
  deleteDraftEntry,
  deleteDraftEntryCommandSchemaV1,
  deleteDraftStyle,
  deleteDraftStyleCommandSchemaV1,
  deletedDraftAssetSchemaV1,
  deleteUnpublishedPackageCommandSchemaV1,
  getAuthoringDraftCommandSchemaV1,
  importDraftEntries,
  importDraftEntriesCommandSchemaV1,
  listAuthoringPackagesCommandSchemaV1,
  reorderDraftEntries,
  reorderDraftEntriesCommandSchemaV1,
  reorderDraftStyles,
  reorderDraftStylesCommandSchemaV1,
  renameDraftAssetCommandSchemaV1,
  renamedDraftAssetSchemaV1,
  requireWorkshopAuthoringEntrySize,
  requireWorkshopAuthoringReadmeSize,
  requireWorkshopAuthoringStyleSize,
  updateDraftEntry,
  updateDraftEntryCommandSchemaV1,
  updateDraftBasic,
  updateDraftBasicCommandSchemaV1,
  updateDraftReadme,
  updateDraftReadmeCommandSchemaV1,
  updateDraftRelations,
  updateDraftRelationsCommandSchemaV1,
  updateDraftStyle,
  updateDraftStyleCommandSchemaV1,
  workshopDraftIdSchema,
  workshopPackageRecordIdSchema,
  workshopWorkItemIdSchema,
  WorkshopAuthoringError,
  type AuthoringPackageListItem,
  type CreatedDraftEntry,
  type CreatedNextVersionDraft,
  type CreatedPackageDraft,
  type LoadedAuthoringDraft,
  type RenamedDraftAsset,
  type SavedAuthoringDraft,
  type WorkshopAuthoringErrorCode,
} from '@/modules/authoring/domain';
import type { AuthoringDraftSliceAddressV1 } from '@/modules/content/domain';
import {
  hasWorkshopCapability,
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import { encodeAuthoringDraftForStorage } from '@/modules/content/server';
import { v4 as uuidV4, v7 as uuidV7 } from 'uuid';

import type {
  DeletedDraftAssetMutation,
  DeletedUnpublishedPackageMutation,
  PreparedDraftAssetReferenceRewrite,
  PrivateImageGcHandoff,
  PersistenceResult,
  WorkshopAuthoringPersistence,
} from './persistence';

export type WorkshopIdGenerator = () => string;
export type WorkshopClock = () => Date;

const BASIC_SLICE = [{ kind: 'basic', itemKey: '' }] as const satisfies
  readonly AuthoringDraftSliceAddressV1[];
const RELATIONS_SLICE = [{ kind: 'relations', itemKey: '' }] as const satisfies
  readonly AuthoringDraftSliceAddressV1[];
const README_SLICE = [{ kind: 'readme', itemKey: '' }] as const satisfies
  readonly AuthoringDraftSliceAddressV1[];
const ORDERING_SLICE = [{ kind: 'ordering', itemKey: '' }] as const satisfies
  readonly AuthoringDraftSliceAddressV1[];

function styleSlices(
  path: string,
  includeOrdering = false,
): readonly AuthoringDraftSliceAddressV1[] {
  return includeOrdering
    ? [{ kind: 'style', itemKey: path }, ...ORDERING_SLICE]
    : [{ kind: 'style', itemKey: path }];
}

function entrySlices(
  entryIds: readonly string[],
  includeOrdering = false,
): readonly AuthoringDraftSliceAddressV1[] {
  return [
    ...entryIds.map((itemKey) => ({ kind: 'entry' as const, itemKey })),
    ...(includeOrdering ? ORDERING_SLICE : []),
  ];
}

const failureMessages: Readonly<Record<WorkshopAuthoringErrorCode, string>> = {
  DRAFT_NOT_FOUND: 'The requested Workshop draft does not exist',
  DRAFT_NOT_EDITABLE: 'The requested Workshop draft is not editable',
  DRAFT_REVISION_CONFLICT: 'The Workshop draft revision is stale',
  DRAFT_DATA_INVALID: 'The persisted Workshop draft is invalid',
  ENTRY_NOT_FOUND: 'The requested Workshop entry does not exist',
  ENTRY_IDENTITY_CHANGED: 'A server-owned Workshop entry identity was changed',
  ENTRY_CONVERSION_INVALID: 'The Workshop entry cannot use the requested representation',
  ENTRY_ORDER_INVALID: 'Workshop entry ordering is not a complete type-safe permutation',
  RELATION_TARGET_UNAVAILABLE: 'A requested Workshop relation target is unavailable',
  STYLE_NOT_FOUND: 'The requested Workshop style does not exist',
  STYLE_PATH_CONFLICT: 'The requested Workshop style path is already in use',
  STYLE_ORDER_INVALID: 'Workshop style ordering is not a complete permutation',
  ASSET_NOT_FOUND: 'The requested Workshop asset does not exist',
  ASSET_PATH_CONFLICT: 'The requested Workshop asset path is already in use',
  ASSET_REFERENCE_PARSE_FAILED: 'The Workshop asset references could not be parsed safely',
  AUTHORING_SECTION_TOO_LARGE: 'The Workshop authoring section exceeds its content size limit',
  MUTABLE_DRAFT_QUOTA_EXCEEDED: 'The publisher unpublished content quota would be exceeded',
  PACKAGE_NOT_FOUND: 'The requested Workshop package does not exist',
  PACKAGE_RELEASE_NOT_FOUND: 'The Workshop package has no published release',
  PACKAGE_RELEASE_DATA_INVALID: 'The latest Workshop release is invalid',
  PACKAGE_WORKFLOW_ACTIVE: 'Workshop package work is still in progress; retry after it finishes',
  PACKAGE_ALREADY_PUBLISHED: 'A published Workshop package cannot be permanently deleted',
  PACKAGE_SLUG_CONFLICT: 'The Workshop package slug is already in use',
  PROFILE_USAGE_NOT_FOUND: 'The Workshop publisher usage record does not exist',
};

function unwrapPersistenceResult<Value>(result: PersistenceResult<Value>): Value {
  if (result.ok) return result.value;
  throw new WorkshopAuthoringError(result.code, failureMessages[result.code]);
}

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
  createMod: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<CreatedPackageDraft>;
  createDlc: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<CreatedPackageDraft>;
  createNextVersionDraft: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<CreatedNextVersionDraft>;
  getDraft: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<LoadedAuthoringDraft>;
  listPackages: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<readonly AuthoringPackageListItem[]>;
  updateBasic: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  updateRelations: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  updateReadme: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  createStyle: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  updateStyle: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  deleteStyle: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  reorderStyles: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  createEntry: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<CreatedDraftEntry>;
  importEntries: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  updateEntry: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  convertEntry: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  deleteEntry: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  reorderEntries: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  renameAsset: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
    references: PreparedDraftAssetReferenceRewrite,
  ) => Promise<RenamedDraftAsset>;
  deleteAsset: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
    references: PreparedDraftAssetReferenceRewrite,
  ) => Promise<DeletedDraftAssetMutation>;
  deleteCover: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
    references: PreparedDraftAssetReferenceRewrite,
  ) => Promise<DeletedDraftAssetMutation>;
  deleteUnpublishedPackage: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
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
  generateRegexId: WorkshopIdGenerator = uuidV4,
  now: WorkshopClock = () => new Date(),
  relationCatalog: WorkshopAuthoringRelationCatalog<Transaction> = EMPTY_RELATION_CATALOG,
): WorkshopAuthoringService<Transaction> {
  const identities = Object.freeze({
    entryId: () => `entry_${generateId()}`,
    regexId: generateRegexId,
  });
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
  async function createPackageDraft(
    type: 'dlc' | 'mod',
    actor: WorkshopActor,
    transaction: Transaction,
    rawCommand: unknown,
  ): Promise<CreatedPackageDraft> {
    requireWorkshopCapability(actor, type === 'dlc' ? 'manage_dlc' : 'create_mod');
    const command = createPackageDraftCommandSchemaV1.parse(rawCommand);
    const draft = createBlankAuthoringDraft(command.data.displayName);
    return unwrapPersistenceResult(await persistence.createPackageDraft(transaction, {
      actor,
      type,
      slug: command.data.slug,
      packageRecordId: workshopPackageRecordIdSchema.parse(generateId()),
      workItemId: workshopWorkItemIdSchema.parse(generateId()),
      draftId: workshopDraftIdSchema.parse(generateId()),
      encodedDraft: encodeAuthoringDraftForStorage(draft),
    }));
  }

  return Object.freeze({
    createMod: (actor, transaction, command) => (
      createPackageDraft('mod', actor, transaction, command)
    ),
    createDlc: (actor, transaction, command) => (
      createPackageDraft('dlc', actor, transaction, command)
    ),

    async createNextVersionDraft(actor, transaction, rawCommand) {
      requirePackageAuthoringCapability(actor);
      const command = createNextVersionDraftCommandSchemaV1.parse(rawCommand);
      const created = unwrapPersistenceResult(await persistence.createNextVersionDraft(
        transaction,
        {
          actor,
          packageRecordId: command.data.packageRecordId,
          workItemId: workshopWorkItemIdSchema.parse(generateId()),
          draftId: workshopDraftIdSchema.parse(generateId()),
        },
      ));
      return createdNextVersionDraftSchemaV1.parse(created);
    },

    async getDraft(actor, transaction, rawCommand) {
      const command = getAuthoringDraftCommandSchemaV1.parse(rawCommand);
      return unwrapPersistenceResult(await persistence.getDraft(transaction, {
        actor,
        draftId: command.data.draftId,
      }));
    },

    async listPackages(actor, transaction, rawCommand) {
      listAuthoringPackagesCommandSchemaV1.parse(rawCommand);
      return unwrapPersistenceResult(await persistence.listPackages(transaction, { actor }));
    },

    async updateBasic(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = updateDraftBasicCommandSchemaV1.parse(rawCommand);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => ({
          draft: updateDraftBasic(currentDraft, command.data),
          changedSlices: BASIC_SLICE,
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: null,
        }),
      }));
      return mutation.savedDraft;
    },

    async updateRelations(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = updateDraftRelationsCommandSchemaV1.parse(rawCommand);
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
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => ({
          draft: updateDraftRelations(currentDraft, command.data),
          changedSlices: RELATIONS_SLICE,
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: null,
        }),
      }));
      return mutation.savedDraft;
    },

    async updateReadme(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = updateDraftReadmeCommandSchemaV1.parse(rawCommand);
      requireWorkshopAuthoringReadmeSize(command.data.readme);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => ({
          draft: updateDraftReadme(currentDraft, command.data.readme),
          changedSlices: README_SLICE,
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: null,
        }),
      }));
      return mutation.savedDraft;
    },

    async createStyle(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = createDraftStyleCommandSchemaV1.parse(rawCommand);
      requireWorkshopAuthoringStyleSize(command.data.content);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => ({
          draft: createDraftStyle(currentDraft, command.data.path, command.data.content),
          changedSlices: styleSlices(command.data.path, true),
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: null,
        }),
      }));
      return mutation.savedDraft;
    },

    async updateStyle(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = updateDraftStyleCommandSchemaV1.parse(rawCommand);
      requireWorkshopAuthoringStyleSize(command.data.content);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => ({
          draft: updateDraftStyle(currentDraft, command.data.path, command.data.content),
          changedSlices: styleSlices(command.data.path),
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: null,
        }),
      }));
      return mutation.savedDraft;
    },

    async deleteStyle(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = deleteDraftStyleCommandSchemaV1.parse(rawCommand);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => ({
          draft: deleteDraftStyle(currentDraft, command.data.path),
          changedSlices: styleSlices(command.data.path, true),
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: null,
        }),
      }));
      return mutation.savedDraft;
    },

    async reorderStyles(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = reorderDraftStylesCommandSchemaV1.parse(rawCommand);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => ({
          draft: reorderDraftStyles(currentDraft, command.data.styleOrder),
          changedSlices: ORDERING_SLICE,
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: null,
        }),
      }));
      return mutation.savedDraft;
    },

    async createEntry(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = createDraftEntryCommandSchemaV1.parse(rawCommand);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => {
          const created = createDraftEntry(currentDraft, command.data, identities);
          return {
            draft: created.draft,
            changedSlices: entrySlices([created.entryId], true),
            identityDelta: { createdEntryIds: [created.entryId], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
            result: { entryId: created.entryId },
          };
        },
      }));
      return createdDraftEntrySchemaV1.parse({ ...mutation.savedDraft, ...mutation.result });
    },

    async importEntries(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = importDraftEntriesCommandSchemaV1.parse(rawCommand);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => {
          const imported = importDraftEntries(currentDraft, command.data, identities);
          for (const entryId of imported.createdEntryIds) {
            const entry = imported.draft.entries[entryId];
            if (!entry) {
              throw new WorkshopAuthoringError(
                'DRAFT_DATA_INVALID',
                'Imported Workshop entry is missing',
              );
            }
            requireWorkshopAuthoringEntrySize(entry);
          }
          return {
            draft: imported.draft,
            changedSlices: entrySlices([
              ...imported.createdEntryIds,
              ...imported.deletedEntryIds,
            ], true),
            identityDelta: {
              createdEntryIds: imported.createdEntryIds,
              deletedEntryIds: imported.deletedEntryIds,
              createdAssetIds: [],
              deletedAssetIds: [],
            },
            result: null,
          };
        },
      }));
      return mutation.savedDraft;
    },

    async updateEntry(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = updateDraftEntryCommandSchemaV1.parse(rawCommand);
      requireWorkshopAuthoringEntrySize(command.data.entry);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => ({
          draft: updateDraftEntry(currentDraft, command.data.entryId, command.data.entry),
          changedSlices: entrySlices([command.data.entryId]),
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: null,
        }),
      }));
      return mutation.savedDraft;
    },

    async convertEntry(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = convertDraftEntryCommandSchemaV1.parse(rawCommand);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => ({
          draft: convertDraftEntry(currentDraft, command.data.entryId, command.data),
          changedSlices: entrySlices([command.data.entryId]),
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: null,
        }),
      }));
      return mutation.savedDraft;
    },

    async deleteEntry(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = deleteDraftEntryCommandSchemaV1.parse(rawCommand);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => ({
          draft: deleteDraftEntry(currentDraft, command.data.entryId),
          changedSlices: entrySlices([command.data.entryId], true),
          identityDelta: { createdEntryIds: [], deletedEntryIds: [command.data.entryId], createdAssetIds: [], deletedAssetIds: [] },
          result: null,
        }),
      }));
      return mutation.savedDraft;
    },

    async reorderEntries(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = reorderDraftEntriesCommandSchemaV1.parse(rawCommand);
      const mutation = unwrapPersistenceResult(await persistence.mutateDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        reduce: (currentDraft) => ({
          draft: reorderDraftEntries(currentDraft, command.data),
          changedSlices: ORDERING_SLICE,
          identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
          result: null,
        }),
      }));
      return mutation.savedDraft;
    },

    async renameAsset(actor, transaction, rawCommand, references) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = renameDraftAssetCommandSchemaV1.parse(rawCommand);
      const result = unwrapPersistenceResult(await persistence.mutateAsset(transaction, {
        actor,
        draftId: command.data.draftId,
        assetId: command.data.assetId,
        expectedRevision: command.data.expectedRevision,
        references,
        operation: { kind: 'rename', path: command.data.path },
      }));
      return renamedDraftAssetSchemaV1.parse(result);
    },

    async deleteAsset(actor, transaction, rawCommand, references) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = deleteDraftAssetCommandSchemaV1.parse(rawCommand);
      const result = unwrapPersistenceResult(await persistence.mutateAsset(transaction, {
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

    async deleteCover(actor, transaction, rawCommand, references) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = deleteDraftCoverCommandSchemaV1.parse(rawCommand);
      const result = unwrapPersistenceResult(await persistence.mutateAsset(transaction, {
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

    async deleteUnpublishedPackage(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = deleteUnpublishedPackageCommandSchemaV1.parse(rawCommand);
      const deleted = unwrapPersistenceResult(await persistence.deleteUnpublishedPackage(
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
