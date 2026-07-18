import 'server-only';

import {
  createBlankAuthoringDraft,
  createPackageDraftCommandSchemaV1,
  deleteUnpublishedPackageCommandSchemaV1,
  getAuthoringDraftCommandSchemaV1,
  listAuthoringPackagesCommandSchemaV1,
  saveAuthoringDraftCommandSchemaV1,
  workshopDraftIdSchema,
  workshopPackageRecordIdSchema,
  workshopWorkItemIdSchema,
  WorkshopAuthoringError,
  type AuthoringPackageListItem,
  type CreatedPackageDraft,
  type DeletedUnpublishedPackage,
  type LoadedAuthoringDraft,
  type SavedAuthoringDraft,
  type WorkshopAuthoringErrorCode,
} from '@/modules/authoring/domain';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import { v7 as uuidV7 } from 'uuid';

import { encodeAuthoringDraftForStorage } from './draft-storage';
import type {
  PersistenceResult,
  WorkshopAuthoringPersistence,
} from './persistence';

export type WorkshopIdGenerator = () => string;

const failureMessages: Readonly<Record<WorkshopAuthoringErrorCode, string>> = {
  DRAFT_NOT_FOUND: 'The requested Workshop draft does not exist',
  DRAFT_NOT_EDITABLE: 'The requested Workshop draft is not editable',
  DRAFT_REVISION_CONFLICT: 'The Workshop draft revision is stale',
  DRAFT_DATA_INVALID: 'The persisted Workshop draft is invalid',
  SERVER_OWNED_DRAFT_FIELD_CHANGED: 'A server-owned Workshop draft field was changed',
  MUTABLE_DRAFT_QUOTA_EXCEEDED: 'The publisher mutable draft quota would be exceeded',
  PACKAGE_NOT_FOUND: 'The requested Workshop package does not exist',
  PACKAGE_ALREADY_PUBLISHED: 'A published Workshop package cannot be permanently deleted',
  PACKAGE_SLUG_CONFLICT: 'The Workshop package slug is already in use',
  PROFILE_USAGE_NOT_FOUND: 'The Workshop publisher usage record does not exist',
};

function unwrapPersistenceResult<Value>(result: PersistenceResult<Value>): Value {
  if (result.ok) return result.value;
  throw new WorkshopAuthoringError(result.code, failureMessages[result.code]);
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
  saveDraft: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<SavedAuthoringDraft>;
  deleteUnpublishedPackage: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<DeletedUnpublishedPackage>;
}>;

export function createWorkshopAuthoringService<Transaction>(
  persistence: WorkshopAuthoringPersistence<Transaction>,
  generateId: WorkshopIdGenerator = uuidV7,
): WorkshopAuthoringService<Transaction> {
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

    async saveDraft(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = saveAuthoringDraftCommandSchemaV1.parse(rawCommand);
      return unwrapPersistenceResult(await persistence.saveDraft(transaction, {
        actor,
        draftId: command.data.draftId,
        expectedRevision: command.data.expectedRevision,
        draft: command.data.draft,
        encodedDraft: encodeAuthoringDraftForStorage(command.data.draft),
      }));
    },

    async deleteUnpublishedPackage(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = deleteUnpublishedPackageCommandSchemaV1.parse(rawCommand);
      return unwrapPersistenceResult(await persistence.deleteUnpublishedPackage(transaction, {
        actor,
        packageRecordId: command.data.packageRecordId,
      }));
    },
  });
}
