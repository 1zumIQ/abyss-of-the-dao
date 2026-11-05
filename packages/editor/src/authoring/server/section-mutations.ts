import 'server-only';

import {
  convertDraftEntry,
  createDraftEntry,
  createdDraftEntrySchemaV1,
  deleteDraftEntries,
  disableDraftEntryRecursion,
  importDraftEntries,
  reorderDraftEntries,
  updateDraftEntry,
  updateDraftEntryMetadata,
  type ConvertDraftEntryCommandV1,
  type CreateDraftEntryCommand,
  type CreatedDraftEntry,
  type DeleteDraftEntriesCommandV1,
  type DeleteDraftEntryCommandV1,
  type DisableEntryRecursionCommandV1,
  type ImportDraftEntriesCommand,
  type ReorderDraftEntriesCommand,
  type UpdateDraftEntryCommand,
  type UpdateDraftEntryMetadataCommandV3,
} from '@daoyuan/editor/domain/entry-mutations';
import {
  updateDraftOpeningPresets,
  type UpdateDraftOpeningPresetsCommandV2,
  createDraftStyle,
  deleteDraftStyle,
  reorderDraftStyles,
  updateDraftBasic,
  updateDraftReadme,
  updateDraftStyle,
  type CreateDraftStyleCommandV1,
  type DeleteDraftStyleCommandV1,
  type ReorderDraftStylesCommandV1,
  type UpdateDraftBasicCommandV1,
  type UpdateDraftReadmeCommandV1,
  type UpdateDraftStyleCommandV1,
} from '@daoyuan/editor/domain/section-mutations';
import {
  WorkshopAuthoringError,
  type SavedAuthoringDraft,
  type WorkshopAuthoringErrorCode,
} from '@daoyuan/editor/domain/contracts';
import {
  requireWorkshopAuthoringOpeningPresetsWriteSize,
  requireWorkshopAuthoringEntrySize,
  requireWorkshopAuthoringReadmeSize,
  requireWorkshopAuthoringStyleSize,
} from '@daoyuan/editor/domain/section-size';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content';
import type { AuthoringDraftSliceAddressV2 } from '@daoyuan/domain/mod-content/draft-slices';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopAuthoringDrafts } from '@daoyuan/database/workshop/schema';
import {
  isAuthenticWorkshopImageError,
  type WorkshopImageErrorCode,
} from '@daoyuan/domain/assets';
import type { EntryContentCreateAttachmentV1 } from '@daoyuan/domain/assets/entry-content';
import {
  entryContentAttachmentFingerprint,
  lockAttachableEntryContents,
  markEntryContentsAttached,
  readEntryContentAttachmentReplay,
} from '@daoyuan/assets/server/drizzle-entry-content-attachment';
import { attachCreatedResourceEntry } from '@daoyuan/editor/domain/entry-resource-mutations';
import type { DraftEntryIdentityFactory } from '@daoyuan/editor/domain/kinds';
import { eq } from 'drizzle-orm';
import { v4 as uuidV4, v7 as uuidV7 } from 'uuid';

import { loadAuthoringDraftContext } from './draft-read-context';

import {
  applyDraftUpdate,
  persistWorkshopDraftMutation,
  type DraftUpdateProfileRecorder,
} from './drizzle-draft-write';
import {
  unwrapWorkshopAuthoringPersistenceResult,
  type AuthoringDraftMutation,
  type MutateAuthoringDraftRecord,
  type MutatedAuthoringDraft,
} from './persistence';

const BASIC_SLICE = [{ kind: 'basic', itemKey: '' }] as const satisfies
  readonly AuthoringDraftSliceAddressV2[];
const README_SLICE = [{ kind: 'readme', itemKey: '' }] as const satisfies
  readonly AuthoringDraftSliceAddressV2[];
const ORDERING_SLICE = [{ kind: 'ordering', itemKey: '' }] as const satisfies
  readonly AuthoringDraftSliceAddressV2[];

const EMPTY_IDENTITY_DELTA = Object.freeze({
  createdEntryIds: Object.freeze([]),
  deletedEntryIds: Object.freeze([]),
  createdAssetIds: Object.freeze([]),
  deletedAssetIds: Object.freeze([]),
});

function styleSlices(
  path: string,
  includeOrdering = false,
): readonly AuthoringDraftSliceAddressV2[] {
  return includeOrdering
    ? [{ kind: 'style', itemKey: path }, ...ORDERING_SLICE]
    : [{ kind: 'style', itemKey: path }];
}

function entrySlices(
  entryIds: readonly string[],
  includeOrdering = false,
): readonly AuthoringDraftSliceAddressV2[] {
  return [
    ...entryIds.map((itemKey) => ({ kind: 'entry' as const, itemKey })),
    ...(includeOrdering ? ORDERING_SLICE : []),
  ];
}

export type WorkshopSectionMutationOptions = Readonly<{
  generateEntryId?: () => string;
  generateRegexId?: () => string;
  profile?: DraftUpdateProfileRecorder;
}>;

async function mutate<Result>(
  transaction: WorkshopDatabaseTransaction,
  record: MutateAuthoringDraftRecord<Result>,
  profile?: DraftUpdateProfileRecorder,
): Promise<MutatedAuthoringDraft<Result>> {
  return unwrapWorkshopAuthoringPersistenceResult(
    await persistWorkshopDraftMutation(transaction, record, profile),
  );
}

type DraftSectionChange = Omit<AuthoringDraftMutation<null>, 'identityDelta' | 'result'>
  & Partial<Pick<AuthoringDraftMutation<null>, 'identityDelta'>>;

/** Persists a result-free section change; callers check capability and size first. */
async function saveDraftChange(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  target: Readonly<{ draftId: string; expectedRevision: number }>,
  options: WorkshopSectionMutationOptions,
  reduce: (currentDraft: ReadonlyAuthoringDraftData) => DraftSectionChange,
): Promise<SavedAuthoringDraft> {
  return (await mutate(transaction, {
    actor,
    draftId: target.draftId,
    expectedRevision: target.expectedRevision,
    reduce: (currentDraft) => ({
      identityDelta: EMPTY_IDENTITY_DELTA,
      ...reduce(currentDraft),
      result: null,
    }),
  }, options.profile)).savedDraft;
}

export async function updateWorkshopDraftBasic(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftBasicCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: updateDraftBasic(currentDraft, command.data),
    changedSlices: BASIC_SLICE,
  }));
}

export async function updateWorkshopDraftReadme(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftReadmeCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringReadmeSize(command.data.readme);
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: updateDraftReadme(currentDraft, command.data.readme),
    changedSlices: README_SLICE,
  }));
}

export async function createWorkshopDraftStyle(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: CreateDraftStyleCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringStyleSize(command.data.content);
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: createDraftStyle(currentDraft, command.data.path, command.data.content),
    changedSlices: styleSlices(command.data.path, true),
  }));
}

export async function updateWorkshopDraftStyle(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftStyleCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringStyleSize(command.data.content);
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: updateDraftStyle(currentDraft, command.data.path, command.data.content),
    changedSlices: styleSlices(command.data.path),
  }));
}

export async function deleteWorkshopDraftStyle(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteDraftStyleCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: deleteDraftStyle(currentDraft, command.data.path),
    changedSlices: styleSlices(command.data.path, true),
  }));
}

export async function reorderWorkshopDraftStyles(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ReorderDraftStylesCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: reorderDraftStyles(currentDraft, command.data.styleOrder),
    changedSlices: ORDERING_SLICE,
  }));
}

function entryIdentities(options: WorkshopSectionMutationOptions) {
  return Object.freeze({
    entryId: () => `entry_${(options.generateEntryId ?? uuidV7)()}`,
    regexId: options.generateRegexId ?? uuidV4,
  });
}

export async function createWorkshopDraftEntry(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: CreateDraftEntryCommand,
  options: WorkshopSectionMutationOptions = {},
): Promise<CreatedDraftEntry> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  const mutation = await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => {
      const created = createDraftEntry(currentDraft, command.data, entryIdentities(options));
      return {
        draft: created.draft,
        changedSlices: entrySlices([created.entryId], true),
        identityDelta: {
          ...EMPTY_IDENTITY_DELTA,
          createdEntryIds: [created.entryId],
        },
        result: { entryId: created.entryId },
      };
    },
  }, options.profile);
  return createdDraftEntrySchemaV1.parse({ ...mutation.savedDraft, ...mutation.result });
}

type ImportDraftEntriesData = ImportDraftEntriesCommand['data'];

function reduceDraftImport(
  currentDraft: ReadonlyAuthoringDraftData,
  data: ImportDraftEntriesData,
  identities: DraftEntryIdentityFactory,
) {
  const imported = importDraftEntries(currentDraft, data, identities);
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
  return imported;
}

/** The entry-content scope an import attaching uploads runs in. */
export type WorkshopDraftImportEntryContent = Readonly<{
  environment: 'preview' | 'production';
  /** The Editor script availability; attaching a script upload requires it. */
  scriptAuthoringEnabled: boolean;
  now?: () => Date;
}>;

export type WorkshopDraftImportOptions = WorkshopSectionMutationOptions & Readonly<{
  /** Resolved only when the command names `resourceAttachments`, which require it. */
  entryContent?: () => Promise<WorkshopDraftImportEntryContent>;
}>;

/** Upload refusals as the authoring contract reports them. */
const ENTRY_CONTENT_ATTACHMENT_FAILURES = Object.freeze({
  UPLOAD_INTENT_NOT_FOUND: 'UPLOAD_INTENT_NOT_FOUND',
  UPLOAD_INTENT_EXPIRED: 'UPLOAD_INTENT_EXPIRED',
  UPLOAD_INTENT_STATE_CONFLICT: 'UPLOAD_INTENT_STATE_CONFLICT',
  PRIVATE_IMAGE_NOT_AVAILABLE: 'UPLOAD_INTENT_STATE_CONFLICT',
  SCRIPT_AUTHORING_UNAVAILABLE: 'SCRIPT_AUTHORING_UNAVAILABLE',
} satisfies Partial<Record<WorkshopImageErrorCode, WorkshopAuthoringErrorCode>>);

function asAuthoringAttachmentFailure(error: unknown): unknown {
  if (!isAuthenticWorkshopImageError(error)) return error;
  const code = ENTRY_CONTENT_ATTACHMENT_FAILURES[error.code as keyof typeof ENTRY_CONTENT_ATTACHMENT_FAILURES];
  return code === undefined ? error : new WorkshopAuthoringError(code, error.message, { cause: error });
}

/**
 * Imports Tavern entries. Inline candidates and Regex/script uploads
 * (`resourceAttachments`, in file order after the inline entries) land in one
 * Draft revision: a replacement clears the old entries only together with
 * every attachment, and one refused upload changes nothing. A retried command
 * whose uploads this command already attached replays its saved revision.
 */
export async function importWorkshopDraftEntries(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ImportDraftEntriesCommand,
  options: WorkshopDraftImportOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  const identities = entryIdentities(options);
  const attachments: readonly EntryContentCreateAttachmentV1[] = 'resourceAttachments' in command.data
    ? (command.data as Readonly<{ resourceAttachments: readonly EntryContentCreateAttachmentV1[] }>).resourceAttachments
    : [];
  if (attachments.length === 0) {
    return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => {
      const imported = reduceDraftImport(currentDraft, command.data, identities);
      return {
        draft: imported.draft,
        changedSlices: entrySlices([
          ...imported.createdEntryIds,
          ...imported.deletedEntryIds,
        ], true),
        identityDelta: {
          ...EMPTY_IDENTITY_DELTA,
          createdEntryIds: imported.createdEntryIds,
          deletedEntryIds: imported.deletedEntryIds,
        },
      };
    });
  }

  if (options.entryContent === undefined) {
    throw new Error('Importing entry-content uploads requires their entry-content scope');
  }
  const entryContent = await options.entryContent();
  const { draftId, expectedRevision } = command.data;
  const attachedAt = (entryContent.now ?? (() => new Date()))();
  const context = await loadAuthoringDraftContext(transaction, actor, draftId);
  if (!context) throw new WorkshopAuthoringError('DRAFT_NOT_FOUND', 'The Workshop Draft does not exist');
  const owner = {
    ownerProfileId: context.row.ownerProfileId ?? actor.profileId,
    environment: entryContent.environment,
  } as const;
  const replayRecord = {
    ...owner,
    draftId,
    uploadIntentIds: attachments.map((attachment) => attachment.uploadIntentId),
    attachmentFingerprint: entryContentAttachmentFingerprint(command.data),
  };
  const replayed = await readImportReplay(transaction, replayRecord);
  if (replayed) return replayed;

  let mutation: Awaited<ReturnType<typeof applyDraftUpdate<null>>>;
  try {
    mutation = await applyDraftUpdate(transaction, {
      actor,
      draftId,
      expectedRevision,
      requiredPrivateUsageProfileIds: [owner.ownerProfileId],
    }, async ({ transaction: readTransaction, lockedDraft }) => {
      const uploads = await lockAttachableEntryContents(readTransaction, {
        ...owner,
        draftId,
        packageRecordId: lockedDraft.packageRecordId,
        uploadIntentIds: replayRecord.uploadIntentIds,
        attachedAt,
        scriptAuthoringEnabled: entryContent.scriptAuthoringEnabled,
      });
      const imported = reduceDraftImport(lockedDraft.draft, command.data, identities);
      let draft = imported.draft;
      const attached = uploads.map((upload, index) => {
        const { name, enabled, localId } = attachments[index]!;
        const created = attachCreatedResourceEntry(draft, {
          type: upload.type,
          metadata: { name, enabled, localId },
          source: upload.source,
        }, identities);
        draft = created.draft;
        return { uploadIntentId: upload.uploadIntentId, entryId: created.entryId };
      });
      const createdEntryIds = [...imported.createdEntryIds, ...attached.map(({ entryId }) => entryId)];
      return {
        draft,
        changedSlices: entrySlices([...createdEntryIds, ...imported.deletedEntryIds], true),
        identityDelta: {
          ...EMPTY_IDENTITY_DELTA,
          createdEntryIds,
          deletedEntryIds: imported.deletedEntryIds,
        },
        result: null,
        afterWrite: ({ transaction: writeTransaction, savedDraft }) => markEntryContentsAttached(writeTransaction, {
          attachments: attached,
          attachmentFingerprint: replayRecord.attachmentFingerprint,
          draftRevision: savedDraft.revision,
          attachedAt,
        }),
      };
    }, options.profile);
  } catch (error) {
    throw asAuthoringAttachmentFailure(error);
  }
  if (!mutation.ok) {
    // A concurrent copy of this command may have committed while this one waited.
    const committed = await readImportReplay(transaction, replayRecord);
    if (committed) return committed;
  }
  return unwrapWorkshopAuthoringPersistenceResult(mutation).savedDraft;
}

/** The saved revision of an import that already attached these uploads, while it is current. */
async function readImportReplay(
  transaction: WorkshopDatabaseTransaction,
  record: Parameters<typeof readEntryContentAttachmentReplay>[1],
): Promise<SavedAuthoringDraft | null> {
  const replay = await readEntryContentAttachmentReplay(transaction, record);
  if (replay.kind === 'none') return null;
  if (replay.kind === 'conflict') {
    throw new WorkshopAuthoringError(
      'UPLOAD_INTENT_STATE_CONFLICT',
      'An entry-content upload of this import was attached by another command',
    );
  }
  const [draft] = await transaction
    .select({
      revision: workshopAuthoringDrafts.revision,
      payloadBytes: workshopAuthoringDrafts.payloadBytes,
    })
    .from(workshopAuthoringDrafts)
    .where(eq(workshopAuthoringDrafts.draftId, record.draftId));
  // A later revision makes the retried command stale; its CAS reports that.
  if (!draft || draft.revision !== replay.revision) return null;
  return { draftId: record.draftId, revision: replay.revision, changed: true, payloadBytes: draft.payloadBytes };
}

export async function updateWorkshopDraftEntry(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftEntryCommand,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringEntrySize(command.data.entry);
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: updateDraftEntry(currentDraft, command.data.entryId, command.data.entry),
    changedSlices: entrySlices([command.data.entryId]),
  }));
}

/** Regex/script metadata saves touch only the entry reference, never its resource. */
export async function updateWorkshopDraftEntryMetadata(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftEntryMetadataCommandV3,
  options: WorkshopSectionMutationOptions & Readonly<{ scriptAuthoringEnabled: boolean }>,
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  const { entryId, name, enabled } = command.data;
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => {
    // The Editor script availability governs every script resource authoring action.
    const entry = currentDraft.entries[entryId];
    if (entry && editorEntryKind(entry.type).requiresScriptEditing && !options.scriptAuthoringEnabled) {
      throw new WorkshopAuthoringError('SCRIPT_AUTHORING_UNAVAILABLE', 'Script authoring is not available');
    }
    return {
      draft: updateDraftEntryMetadata(currentDraft, entryId, {
        ...(name === undefined ? {} : { name }),
        ...(enabled === undefined ? {} : { enabled }),
      }),
      changedSlices: entrySlices([entryId]),
    };
  });
}

export async function convertWorkshopDraftEntry(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ConvertDraftEntryCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: convertDraftEntry(currentDraft, command.data.entryId, command.data),
    changedSlices: entrySlices([command.data.entryId]),
  }));
}

export async function deleteWorkshopDraftEntry(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteDraftEntryCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  return deleteWorkshopDraftEntries(actor, transaction, {
    schemaVersion: command.schemaVersion,
    data: {
      draftId: command.data.draftId,
      expectedRevision: command.data.expectedRevision,
      entryIds: [command.data.entryId],
    },
  }, options);
}

export async function deleteWorkshopDraftEntries(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteDraftEntriesCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: deleteDraftEntries(currentDraft, command.data.entryIds),
    changedSlices: entrySlices(command.data.entryIds, true),
    identityDelta: {
      ...EMPTY_IDENTITY_DELTA,
      deletedEntryIds: command.data.entryIds,
    },
  }));
}

export async function disableWorkshopDraftEntryRecursion(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DisableEntryRecursionCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => {
    const { draft, affectedEntryIds } = disableDraftEntryRecursion(currentDraft);
    return { draft, changedSlices: entrySlices(affectedEntryIds) };
  });
}

export async function reorderWorkshopDraftEntries(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ReorderDraftEntriesCommand,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: reorderDraftEntries(currentDraft, command.data),
    changedSlices: ORDERING_SLICE,
  }));
}

export async function updateWorkshopDraftOpeningPresets(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftOpeningPresetsCommandV2,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringOpeningPresetsWriteSize({
    openingPresets: command.data.openingPresets,
    openingPresetOrder: command.data.openingPresetOrder,
  });
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: updateDraftOpeningPresets(currentDraft, command.data),
    changedSlices: [{ kind: 'opening_presets', itemKey: '' }],
  }));
}
