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
  type ConvertDraftEntryCommandV1,
  type CreateDraftEntryCommandV1,
  type CreatedDraftEntry,
  type DeleteDraftEntriesCommandV1,
  type DeleteDraftEntryCommandV1,
  type DisableEntryRecursionCommandV1,
  type ImportDraftEntriesCommandV1,
  type ReorderDraftEntriesCommandV1,
  type UpdateDraftEntryCommandV1,
} from '@/modules/authoring/domain/entry-mutations';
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
} from '@/modules/authoring/domain/section-mutations';
import {
  WorkshopAuthoringError,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain/contracts';
import {
  requireWorkshopAuthoringOpeningPresetsWriteSize,
  requireWorkshopAuthoringEntrySize,
  requireWorkshopAuthoringReadmeSize,
  requireWorkshopAuthoringStyleSize,
} from '@/modules/authoring/domain/section-size';
import type { AuthoringDraftSliceAddressV2 } from '@/modules/content/domain/draft-slices';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import { v4 as uuidV4, v7 as uuidV7 } from 'uuid';

import {
  persistWorkshopDraftMutation,
  type DraftUpdateProfileRecorder,
} from './drizzle-draft-write';
import {
  unwrapWorkshopAuthoringPersistenceResult,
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

export async function updateWorkshopDraftBasic(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftBasicCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => ({
      draft: updateDraftBasic(currentDraft, command.data),
      changedSlices: BASIC_SLICE,
      identityDelta: EMPTY_IDENTITY_DELTA,
      result: null,
    }),
  }, options.profile)).savedDraft;
}

export async function updateWorkshopDraftReadme(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftReadmeCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringReadmeSize(command.data.readme);
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => ({
      draft: updateDraftReadme(currentDraft, command.data.readme),
      changedSlices: README_SLICE,
      identityDelta: EMPTY_IDENTITY_DELTA,
      result: null,
    }),
  }, options.profile)).savedDraft;
}

export async function createWorkshopDraftStyle(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: CreateDraftStyleCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringStyleSize(command.data.content);
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => ({
      draft: createDraftStyle(currentDraft, command.data.path, command.data.content),
      changedSlices: styleSlices(command.data.path, true),
      identityDelta: EMPTY_IDENTITY_DELTA,
      result: null,
    }),
  }, options.profile)).savedDraft;
}

export async function updateWorkshopDraftStyle(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftStyleCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringStyleSize(command.data.content);
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => ({
      draft: updateDraftStyle(currentDraft, command.data.path, command.data.content),
      changedSlices: styleSlices(command.data.path),
      identityDelta: EMPTY_IDENTITY_DELTA,
      result: null,
    }),
  }, options.profile)).savedDraft;
}

export async function deleteWorkshopDraftStyle(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteDraftStyleCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => ({
      draft: deleteDraftStyle(currentDraft, command.data.path),
      changedSlices: styleSlices(command.data.path, true),
      identityDelta: EMPTY_IDENTITY_DELTA,
      result: null,
    }),
  }, options.profile)).savedDraft;
}

export async function reorderWorkshopDraftStyles(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ReorderDraftStylesCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => ({
      draft: reorderDraftStyles(currentDraft, command.data.styleOrder),
      changedSlices: ORDERING_SLICE,
      identityDelta: EMPTY_IDENTITY_DELTA,
      result: null,
    }),
  }, options.profile)).savedDraft;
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
  command: CreateDraftEntryCommandV1,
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

export async function importWorkshopDraftEntries(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ImportDraftEntriesCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => {
      const imported = importDraftEntries(currentDraft, command.data, entryIdentities(options));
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
          ...EMPTY_IDENTITY_DELTA,
          createdEntryIds: imported.createdEntryIds,
          deletedEntryIds: imported.deletedEntryIds,
        },
        result: null,
      };
    },
  }, options.profile)).savedDraft;
}

export async function updateWorkshopDraftEntry(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftEntryCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringEntrySize(command.data.entry);
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => ({
      draft: updateDraftEntry(currentDraft, command.data.entryId, command.data.entry),
      changedSlices: entrySlices([command.data.entryId]),
      identityDelta: EMPTY_IDENTITY_DELTA,
      result: null,
    }),
  }, options.profile)).savedDraft;
}

export async function convertWorkshopDraftEntry(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ConvertDraftEntryCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => ({
      draft: convertDraftEntry(currentDraft, command.data.entryId, command.data),
      changedSlices: entrySlices([command.data.entryId]),
      identityDelta: EMPTY_IDENTITY_DELTA,
      result: null,
    }),
  }, options.profile)).savedDraft;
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
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => ({
      draft: deleteDraftEntries(currentDraft, command.data.entryIds),
      changedSlices: entrySlices(command.data.entryIds, true),
      identityDelta: {
        ...EMPTY_IDENTITY_DELTA,
        deletedEntryIds: command.data.entryIds,
      },
      result: null,
    }),
  }, options.profile)).savedDraft;
}

export async function disableWorkshopDraftEntryRecursion(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DisableEntryRecursionCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => {
      const { draft, affectedEntryIds } = disableDraftEntryRecursion(currentDraft);
      return {
        draft,
        changedSlices: entrySlices(affectedEntryIds),
        identityDelta: EMPTY_IDENTITY_DELTA,
        result: null,
      };
    },
  }, options.profile)).savedDraft;
}

export async function reorderWorkshopDraftEntries(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ReorderDraftEntriesCommandV1,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return (await mutate(transaction, {
    actor,
    draftId: command.data.draftId,
    expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => ({
      draft: reorderDraftEntries(currentDraft, command.data),
      changedSlices: ORDERING_SLICE,
      identityDelta: EMPTY_IDENTITY_DELTA,
      result: null,
    }),
  }, options.profile)).savedDraft;
}

export async function updateWorkshopDraftOpeningPresets(actor: WorkshopActor, transaction: WorkshopDatabaseTransaction, command: UpdateDraftOpeningPresetsCommandV2, options: WorkshopSectionMutationOptions = {}): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  requireWorkshopAuthoringOpeningPresetsWriteSize({
    openingPresets: command.data.openingPresets,
    openingPresetOrder: command.data.openingPresetOrder,
  });
  return (await mutate(transaction, {
    actor, draftId: command.data.draftId, expectedRevision: command.data.expectedRevision,
    reduce: (currentDraft) => ({ draft: updateDraftOpeningPresets(currentDraft, command.data), changedSlices: [{ kind: 'opening_presets', itemKey: '' }], identityDelta: EMPTY_IDENTITY_DELTA, result: null }),
  }, options.profile)).savedDraft;
}
