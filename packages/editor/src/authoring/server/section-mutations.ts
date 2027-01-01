import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import { workshopEntryId } from '@daoyuan/content/workshop-identity';
import {
  convertDraftEntry,
  createDraftEntry,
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
import { editDraftEntries, type EditDraftEntriesCommand, type EditedDraftEntries } from '@daoyuan/editor/domain/entry-edits';
import { createDraftReplacement, updateDraftReplacement } from '@daoyuan/editor/domain/entry-replacements';
import type { ReplacementOriginal } from '@daoyuan/domain/submission/content';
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
  workshopAuthoringErrorCodeSchema,
} from '@daoyuan/editor/domain/contracts';
import {
  requireWorkshopAuthoringOpeningPresetsWriteSize,
  requireWorkshopAuthoringEntrySize,
  requireWorkshopAuthoringReadmeSize,
  requireWorkshopAuthoringStyleSize,
} from '@daoyuan/editor/domain/section-size';
import type { PreparedPatch } from '@daoyuan/assets/server/persistence';
import { isResourceReplacement } from '@daoyuan/domain/entry-content/resource';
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
} from '@daoyuan/domain/assets';
import type { EntryContentCreateAttachmentV1 } from '@daoyuan/domain/assets/entry-content';
import {
  entryContentAttachmentFingerprint,
  readEntryContentAttachmentReplay,
} from '@daoyuan/assets/server/drizzle-entry-content-attachment';
import {
  effectivePrivateResourceOwner,
  readAuthorizedDraftPackageScope,
} from '@daoyuan/assets/server/drizzle-persistence-primitives';
import { attachCreatedResourceEntries } from '@daoyuan/editor/domain/entry-resource-mutations';
import type { DraftEntryIdentityFactory } from '@daoyuan/editor/domain/kinds';
import { eq } from 'drizzle-orm';
import { v4 as uuidV4, v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

import { drizzleDraftAdmission } from './drizzle-draft-admission';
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
    entryId: () => workshopEntryId((options.generateEntryId ?? uuidV7)()),
    regexId: options.generateRegexId ?? uuidV4,
  });
}

type EntryMutationOptions = WorkshopSectionMutationOptions & Readonly<{
  original?: ReplacementOriginal;
  patchResource?: PreparedPatch & { scriptAuthoringEnabled: boolean };
}>;

const savePatchResource = Effect.fn('editor.save-patch-resource')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  data: Extract<CreateDraftEntryCommand['data'] | UpdateDraftEntryCommand['data'], { ownerVersion: string }>,
  options: EntryMutationOptions,
): Effect.fn.Return<MutatedAuthoringDraft<Pick<CreatedDraftEntry, 'entryId'>>, unknown> {
  const { draftId, expectedRevision, entry } = data;
  const patchResource = options.patchResource;
  if (!patchResource) throw new WorkshopAuthoringError('ENTRY_CONTENT_RESOURCE_REQUIRED', 'Missing prepared patch');
  const { uploadIntentId, environment } = patchResource;
  const outcome = yield* applyPreparedEntryContentUploads(transaction, {
    actor, draftId, expectedRevision, environment, patchResource,
    uploadIntentIds: uploadIntentId ? [uploadIntentId] : [],
    attachmentFingerprint: entryContentAttachmentFingerprint({ draftId, expectedRevision, uploadIntentId }),
    attachedAt: new Date(),
    scriptAuthoringEnabled: patchResource.scriptAuthoringEnabled,
  }, () => Effect.succeed(null), (current, [upload]) => {
    if (!upload || upload.type !== entry.type) throw new WorkshopAuthoringError('UPLOAD_INTENT_STATE_CONFLICT', 'Patch kind mismatch');
    const reference = { type: upload.type, operation: entry.operation, target: entry.target, source: upload.source };
    const { draft, entryId } = 'entryId' in data
      ? { draft: updateDraftReplacement(current, data.entryId, reference), entryId: data.entryId }
      : createDraftReplacement(current, reference, entryIdentities(options));
    return {
      draft, changedSlices: entrySlices([entryId]),
      identityDelta: 'entryId' in data ? EMPTY_IDENTITY_DELTA : { ...EMPTY_IDENTITY_DELTA, createdEntryIds: [entryId] },
      attachments: uploadIntentId ? [{ uploadIntentId, entryId }] : [],
      result: { entryId },
    };
  }, options.profile).pipe(Effect.mapError(asAuthoringAttachmentFailure));
  if (outcome.kind === 'replay') return outcome.value;
  return unwrapWorkshopAuthoringPersistenceResult(outcome.value);
});

function requireOriginal(options: EntryMutationOptions): ReplacementOriginal {
  if (options.original === undefined) {
    throw new WorkshopAuthoringError('REPLACEMENT_ORIGINAL_UNAVAILABLE', 'A replacement requires its exact original');
  }
  return options.original;
}

export function createWorkshopDraftEntry(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: CreateDraftEntryCommand,
  options: EntryMutationOptions = {},
): Promise<CreatedDraftEntry> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    if ('ownerVersion' in command.data && isResourceReplacement(command.data.entry)) {
      const mutation = yield* savePatchResource(actor, transaction, command.data, options);
      return { ...mutation.savedDraft, ...mutation.result };
    }
    const mutation = yield* mutate(transaction, {
      actor,
      draftId: command.data.draftId,
      expectedRevision: command.data.expectedRevision,
      reduce: (currentDraft) => {
        const identities = entryIdentities(options);
        const created = 'ownerVersion' in command.data
          ? createDraftReplacement(currentDraft, { ...command.data.entry, original: requireOriginal(options) }, identities)
          : createDraftEntry(currentDraft, command.data, identities);
        return {
          draft: created.draft,
          changedSlices: entrySlices([created.entryId], !('ownerVersion' in command.data)),
          identityDelta: {
            ...EMPTY_IDENTITY_DELTA,
            createdEntryIds: [created.entryId],
          },
          result: { entryId: created.entryId },
        };
      },
    }, options.profile);
    return { ...mutation.savedDraft, ...mutation.result };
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
  environment: PackageReleaseEnvironment;
  /** The Editor script availability; attaching a script upload requires it. */
  scriptAuthoringEnabled: boolean;
  now?: () => Date;
}>;

export type WorkshopDraftImportOptions = WorkshopSectionMutationOptions & Readonly<{
  /** Resolved only when the command names `resourceAttachments`, which require it. */
  entryContent?: () => Promise<WorkshopDraftImportEntryContent>;
}>;

/** Upload refusals as the authoring contract reports them. */
export function asAuthoringAttachmentFailure(error: unknown): unknown {
  if (!isAuthenticWorkshopImageError(error)) return error;
  const code = workshopAuthoringErrorCodeSchema.safeParse(
    error.code === 'PRIVATE_IMAGE_NOT_AVAILABLE' ? 'UPLOAD_INTENT_STATE_CONFLICT' : error.code,
  );
  return code.success ? new WorkshopAuthoringError(code.data, error.message, { cause: error }) : error;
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
    const scope = yield* readAuthorizedDraftPackageScope(transaction, drizzleDraftAdmission, actor, draftId);
    if (!scope) throw new WorkshopAuthoringError('DRAFT_NOT_FOUND', 'The Workshop Draft does not exist');
    const replayRecord = {
      ownerProfileId: effectivePrivateResourceOwner(actor, scope),
      environment: entryContent.environment,
      draftId,
      uploadIntentIds: attachments.map((attachment) => attachment.uploadIntentId),
      attachmentFingerprint: entryContentAttachmentFingerprint(command.data),
    };
    return yield* applyPreparedEntryContentUploads(transaction, {
      ...replayRecord,
      actor,
      expectedRevision,
      attachedAt,
      scriptAuthoringEnabled: entryContent.scriptAuthoringEnabled,
    }, () => readImportReplay(transaction, replayRecord), (currentDraft, uploads) => {
      const imported = reduceDraftImport(currentDraft, command.data, identities);
      const { draft, entryIds } = attachCreatedResourceEntries(imported.draft, uploads.map((upload, index) => {
        const { name, enabled, localId } = attachments[index]!;
        return { type: upload.type, metadata: { name, enabled, localId }, source: upload.source };
      }), identities);
      const attached = attachments.map(({ uploadIntentId }, index) => ({
        uploadIntentId,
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
  options: EntryMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    const data = command.data;
    if ('ownerVersion' in data && isResourceReplacement(data.entry)) {
      return (yield* savePatchResource(actor, transaction, data, options)).savedDraft;
    }
    return yield* saveDraftChange(actor, transaction, data, options, (currentDraft) => ({
      draft: 'ownerVersion' in data
        ? updateDraftReplacement(currentDraft, data.entryId, { ...data.entry, original: requireOriginal(options) })
        : updateDraftEntry(currentDraft, data.entryId, data.entry),
      changedSlices: entrySlices([data.entryId]),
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

/** Changes and deletes entries in one revision, or answers why each refused entry keeps all of them unchanged. */
export const editWorkshopDraftEntries = Effect.fn('editor.edit-workshop-draft-entries')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: EditDraftEntriesCommand,
  options: WorkshopSectionMutationOptions & Readonly<{ scriptAuthoringEnabled: boolean }>,
): Effect.fn.Return<EditedDraftEntries, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  const { draftId, expectedRevision, edits, deletedEntryIds } = command.data;
  const { savedDraft, result } = yield* mutate(transaction, {
    actor,
    draftId,
    expectedRevision,
    reduce: (currentDraft) => {
      const { draft, issues } = editDraftEntries(currentDraft, { edits, deletedEntryIds }, options);
      const saved = issues.length === 0;
      return {
        draft,
        changedSlices: saved
          ? entrySlices([...edits.map(({ entryId }) => entryId), ...deletedEntryIds], deletedEntryIds.length > 0)
          : [],
        identityDelta: { ...EMPTY_IDENTITY_DELTA, deletedEntryIds: saved ? deletedEntryIds : [] },
        result: { issues: [...issues] },
      };
    },
  }, options.profile);
  return { ...savedDraft, ...result };
});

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
