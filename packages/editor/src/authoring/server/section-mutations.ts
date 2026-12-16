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
  createDraftReplacement,
  updateDraftReplacement,
  type CreateDraftReplacementCommandV1,
  type UpdateDraftReplacementCommandV1,
} from '@daoyuan/editor/domain/entry-replacements';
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
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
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
  readEntryContentAttachmentReplay,
} from '@daoyuan/assets/server/drizzle-entry-content-attachment';
import { attachCreatedResourceEntries } from '@daoyuan/editor/domain/entry-resource-mutations';
import type { DraftEntryIdentityFactory } from '@daoyuan/editor/domain/kinds';
import { eq } from 'drizzle-orm';
import { v4 as uuidV4, v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

import { loadAuthoringDraftContext } from './draft-read-context';
import { readReplacementOriginal, type WorkshopReplacementOriginalReader } from './replacement-originals';
import { applyPreparedEntryContentUploads } from './prepared-entry-content';

import {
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

const mutate = Effect.fn('editor.mutate')(function* <Result>(
  transaction: WorkshopDatabaseTransaction,
  record: MutateAuthoringDraftRecord<Result>,
  profile?: DraftUpdateProfileRecorder,
): Effect.fn.Return<MutatedAuthoringDraft<Result>, unknown> {
  return unwrapWorkshopAuthoringPersistenceResult(
    (yield* persistWorkshopDraftMutation(transaction, record, profile)),
  );
});

type DraftSectionChange = Omit<AuthoringDraftMutation<null>, 'identityDelta' | 'result'>
  & Partial<Pick<AuthoringDraftMutation<null>, 'identityDelta'>>;

/** Persists a result-free section change; callers check capability and size first. */
const saveDraftChange = Effect.fn('editor.save-draft-change')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  target: Readonly<{ draftId: string; expectedRevision: number }>,
  options: WorkshopSectionMutationOptions,
  reduce: (currentDraft: ReadonlyAuthoringDraftData) => DraftSectionChange,
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  return (yield* mutate(transaction, {
    actor,
    draftId: target.draftId,
    expectedRevision: target.expectedRevision,
    reduce: (currentDraft) => ({
      identityDelta: EMPTY_IDENTITY_DELTA,
      ...reduce(currentDraft),
      result: null,
    }),
  }, options.profile)).savedDraft;
});

export const updateWorkshopDraftBasic = promiseFunction(Effect.fn('editor.update-workshop-draft-basic')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftBasicCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: updateDraftBasic(currentDraft, command.data),
    changedSlices: BASIC_SLICE,
  }));
}));

export function updateWorkshopDraftReadme(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftReadmeCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    requireWorkshopAuthoringReadmeSize(command.data.readme);
    return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
      draft: updateDraftReadme(currentDraft, command.data.readme),
      changedSlices: README_SLICE,
    }));
  }));
}

export function createWorkshopDraftStyle(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: CreateDraftStyleCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    requireWorkshopAuthoringStyleSize(command.data.content);
    return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
      draft: createDraftStyle(currentDraft, command.data.path, command.data.content),
      changedSlices: styleSlices(command.data.path, true),
    }));
  }));
}

export const updateWorkshopDraftStyle = Effect.fn('editor.update-workshop-draft-style')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftStyleCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringStyleSize(command.data.content);
  return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: updateDraftStyle(currentDraft, command.data.path, command.data.content),
    changedSlices: styleSlices(command.data.path),
  }));
});

export const deleteWorkshopDraftStyle = Effect.fn('editor.delete-workshop-draft-style')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteDraftStyleCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: deleteDraftStyle(currentDraft, command.data.path),
    changedSlices: styleSlices(command.data.path, true),
  }));
});

export const reorderWorkshopDraftStyles = Effect.fn('editor.reorder-workshop-draft-styles')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ReorderDraftStylesCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: reorderDraftStyles(currentDraft, command.data.styleOrder),
    changedSlices: ORDERING_SLICE,
  }));
});

function entryIdentities(options: WorkshopSectionMutationOptions) {
  return Object.freeze({
    entryId: () => `entry_${(options.generateEntryId ?? uuidV7)()}`,
    regexId: options.generateRegexId ?? uuidV4,
  });
}

export function createWorkshopDraftEntry(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: CreateDraftEntryCommand,
  options: WorkshopSectionMutationOptions = {},
): Promise<CreatedDraftEntry> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    const mutation = yield* mutate(transaction, {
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
  }));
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
export function importWorkshopDraftEntries(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ImportDraftEntriesCommand,
  options: WorkshopDraftImportOptions = {},
): Promise<SavedAuthoringDraft> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    const identities = entryIdentities(options);
    const attachments: readonly EntryContentCreateAttachmentV1[] = 'resourceAttachments' in command.data
      ? (command.data as Readonly<{ resourceAttachments: readonly EntryContentCreateAttachmentV1[] }>).resourceAttachments
      : [];
    if (attachments.length === 0) {
      return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => {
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
    const entryContent = yield* awaitPort(options.entryContent());
    const { draftId, expectedRevision } = command.data;
    const attachedAt = (entryContent.now ?? (() => new Date()))();
    const context = yield* loadAuthoringDraftContext(transaction, actor, draftId);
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
    return yield* applyPreparedEntryContentUploads(transaction, {
      ...replayRecord,
      actor,
      expectedRevision,
      requiredPrivateUsageProfileIds: [owner.ownerProfileId],
      attachedAt,
      scriptAuthoringEnabled: entryContent.scriptAuthoringEnabled,
    }, () => readImportReplay(transaction, replayRecord), (currentDraft, uploads) => {
      const imported = reduceDraftImport(currentDraft, command.data, identities);
      const { draft, entryIds } = attachCreatedResourceEntries(imported.draft, uploads.map((upload, index) => {
        const { name, enabled, localId } = attachments[index]!;
        return { type: upload.type, metadata: { name, enabled, localId }, source: upload.source };
      }), identities);
      const attached = uploads.map((upload, index) => ({
        uploadIntentId: upload.uploadIntentId,
        entryId: entryIds[index]!,
      }));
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
        attachments: attached,
      };
    }, options.profile).pipe(
      Effect.map((outcome) => outcome.kind === 'replay'
        ? outcome.value
        : unwrapWorkshopAuthoringPersistenceResult(outcome.value).savedDraft),
      Effect.catchDefect(Effect.fail),
      Effect.mapError(asAuthoringAttachmentFailure),
    );
  }));
}

/** The saved revision of an import that already attached these uploads, while it is current. */
const readImportReplay = Effect.fn('editor.read-import-replay')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: Parameters<typeof readEntryContentAttachmentReplay>[1],
): Effect.fn.Return<SavedAuthoringDraft | null, unknown> {
  const replay = yield* readEntryContentAttachmentReplay(transaction, record);
  if (replay.kind === 'none') return null;
  if (replay.kind === 'conflict') {
    throw new WorkshopAuthoringError(
      'UPLOAD_INTENT_STATE_CONFLICT',
      'An entry-content upload of this import was attached by another command',
    );
  }
  const [draft] = yield* awaitPort(transaction
    .select({
      revision: workshopAuthoringDrafts.revision,
      payloadBytes: workshopAuthoringDrafts.payloadBytes,
    })
    .from(workshopAuthoringDrafts)
    .where(eq(workshopAuthoringDrafts.draftId, record.draftId)));
  // A later revision makes the retried command stale; its CAS reports that.
  if (!draft || draft.revision !== replay.revision) return null;
  return { draftId: record.draftId, revision: replay.revision, changed: true, payloadBytes: draft.payloadBytes };
});

export function updateWorkshopDraftEntry(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftEntryCommand,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    requireWorkshopAuthoringEntrySize(command.data.entry);
    return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
      draft: updateDraftEntry(currentDraft, command.data.entryId, command.data.entry),
      changedSlices: entrySlices([command.data.entryId]),
    }));
  }));
}

export type WorkshopReplacementMutationOptions = WorkshopSectionMutationOptions & Readonly<{
  originals: WorkshopReplacementOriginalReader<WorkshopDatabaseTransaction>;
  scriptAuthoringEnabled: () => Promise<boolean>;
}>;

const editableOriginal = Effect.fn('editor.editable-replacement-original')(function* (
  options: WorkshopReplacementMutationOptions,
  transaction: WorkshopDatabaseTransaction,
  target: CreateDraftReplacementCommandV1['data']['target'],
  ownerVersion: string,
) {
  const original = yield* awaitPort(readReplacementOriginal(options.originals, transaction, target, ownerVersion));
  if (editorEntryKind(original.kind).requiresScriptEditing && !(yield* awaitPort(options.scriptAuthoringEnabled()))) {
    return yield* Effect.fail(new WorkshopAuthoringError('SCRIPT_AUTHORING_UNAVAILABLE', 'Script authoring is not available'));
  }
  return original;
});

/**
 * Adds a replacement of an existing built-in or package entry. The patch is
 * checked against the exact original the author edited before the Draft
 * changes; the entry ID is server-generated and the entry takes no ordering
 * slot. The direct dependency on the target owner is the author's to declare.
 */
export function createWorkshopDraftReplacement(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: CreateDraftReplacementCommandV1,
  options: WorkshopReplacementMutationOptions,
): Promise<CreatedDraftEntry> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    const { target, ownerVersion, type, patch } = command.data;
    const original = yield* editableOriginal(options, transaction, target, ownerVersion);
    const mutation = yield* mutate(transaction, {
      actor,
      draftId: command.data.draftId,
      expectedRevision: command.data.expectedRevision,
      reduce: (currentDraft) => {
        const created = createDraftReplacement(currentDraft, { type, target, patch, original }, entryIdentities(options));
        return {
          draft: created.draft,
          changedSlices: entrySlices([created.entryId]),
          identityDelta: { ...EMPTY_IDENTITY_DELTA, createdEntryIds: [created.entryId] },
          result: { entryId: created.entryId },
        };
      },
    }, options.profile);
    return createdDraftEntrySchemaV1.parse({ ...mutation.savedDraft, ...mutation.result });
  }));
}

/**
 * Replaces the patch of an existing replacement after checking it against
 * the exact original the author edited; its type and target never change.
 */
export function updateWorkshopDraftReplacement(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftReplacementCommandV1,
  options: WorkshopReplacementMutationOptions,
): Promise<SavedAuthoringDraft> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    const { entryId, target, ownerVersion, patch } = command.data;
    // The command restates the stored target, which never changes for an
    // entry ID, so the original is read before the Draft is locked.
    const original = yield* editableOriginal(options, transaction, target, ownerVersion);
    return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
      draft: updateDraftReplacement(currentDraft, entryId, { target, patch, original }),
      changedSlices: entrySlices([entryId]),
    }));
  }));
}

/** Regex/script metadata saves touch only the entry reference, never its resource. */
export const updateWorkshopDraftEntryMetadata = Effect.fn('editor.update-workshop-draft-entry-metadata')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftEntryMetadataCommandV3,
  options: WorkshopSectionMutationOptions & Readonly<{ scriptAuthoringEnabled: boolean }>,
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  const { entryId, name, enabled } = command.data;
  return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => {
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
});

export const convertWorkshopDraftEntry = Effect.fn('editor.convert-workshop-draft-entry')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ConvertDraftEntryCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: convertDraftEntry(currentDraft, command.data.entryId, command.data),
    changedSlices: entrySlices([command.data.entryId]),
  }));
});

export const deleteWorkshopDraftEntry = Effect.fn('editor.delete-workshop-draft-entry')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteDraftEntryCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  return yield* removeDraftEntries(actor, transaction, {
    schemaVersion: command.schemaVersion,
    data: {
      draftId: command.data.draftId,
      expectedRevision: command.data.expectedRevision,
      entryIds: [command.data.entryId],
    },
  }, options);
});

const removeDraftEntries = Effect.fn('editor.delete-workshop-draft-entries')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteDraftEntriesCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: deleteDraftEntries(currentDraft, command.data.entryIds),
    changedSlices: entrySlices(command.data.entryIds, true),
    identityDelta: {
      ...EMPTY_IDENTITY_DELTA,
      deletedEntryIds: command.data.entryIds,
    },
  }));
});

export const deleteWorkshopDraftEntries = promiseFunction(removeDraftEntries);

export const disableWorkshopDraftEntryRecursion = promiseFunction(Effect.fn('editor.disable-workshop-draft-entry-recursion')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DisableEntryRecursionCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => {
    const { draft, affectedEntryIds } = disableDraftEntryRecursion(currentDraft);
    return { draft, changedSlices: entrySlices(affectedEntryIds) };
  });
}));

export const reorderWorkshopDraftEntries = Effect.fn('editor.reorder-workshop-draft-entries')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ReorderDraftEntriesCommand,
  options: WorkshopSectionMutationOptions = {},
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: reorderDraftEntries(currentDraft, command.data),
    changedSlices: ORDERING_SLICE,
  }));
});

export const updateWorkshopDraftOpeningPresets = promiseFunction(Effect.fn('editor.update-workshop-draft-opening-presets')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftOpeningPresetsCommandV2,
  options: WorkshopSectionMutationOptions = {},
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringOpeningPresetsWriteSize({
    openingPresets: command.data.openingPresets,
    openingPresetOrder: command.data.openingPresetOrder,
  });
  return yield* saveDraftChange(actor, transaction, command.data, options, (currentDraft) => ({
    draft: updateDraftOpeningPresets(currentDraft, command.data),
    changedSlices: [{ kind: 'opening_presets', itemKey: '' }],
  }));
}));
