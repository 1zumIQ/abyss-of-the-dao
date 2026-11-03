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
import { v4 as uuidV4, v7 as uuidV7 } from 'uuid';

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

export async function importWorkshopDraftEntries(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ImportDraftEntriesCommand,
  options: WorkshopSectionMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return saveDraftChange(actor, transaction, command.data, options, (currentDraft) => {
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
    };
  });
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
