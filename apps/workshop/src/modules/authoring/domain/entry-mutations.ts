import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  displayLabelSchema,
  draftEntrySchemaV1,
  draftRegexEntrySchemaV1,
  entryIdSchema,
  projectDraftEntryPlatformIdentity,
  worldbookEntityDisplayNameSchemaV1,
  type DraftEntryV1,
  type ReadonlyAuthoringDraftDataV2,
} from '@/modules/content/domain';

import {
  WorkshopAuthoringCommandSchemaVersion,
  WorkshopAuthoringError,
  savedAuthoringDraftSchemaV1,
  workshopDraftIdSchema,
} from './contracts';
import {
  deriveTavernWorldbookImportDisplayName,
  tavernJsonImportEntryCandidateSchemaV1,
  tavernJsonImportModeSchemaV1,
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES,
  type TavernJsonImportEntryCandidateV1,
  type TavernJsonImportModeV1,
} from './tavern-json-import';

export const draftEntryTypeSchemaV1 = z.enum(['worldbook', 'character', 'regex']);

const draftMutationBodySchemaV1 = z.object({
  expectedRevision: z.number().int().nonnegative().safe(),
});
const draftMutationAddressSchemaV1 = draftMutationBodySchemaV1.extend({
  draftId: workshopDraftIdSchema,
});

const createDraftEntryBodyDataSchemaV1 = z.discriminatedUnion('type', [
  draftMutationBodySchemaV1.extend({
    type: z.enum(['worldbook', 'character']),
    label: worldbookEntityDisplayNameSchemaV1,
  }),
  draftMutationBodySchemaV1.extend({
    type: z.literal('regex'),
    label: displayLabelSchema,
  }),
]);

export const createDraftEntryBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  createDraftEntryBodyDataSchemaV1,
);

export const createDraftEntryCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.discriminatedUnion('type', [
    draftMutationAddressSchemaV1.extend({
      type: z.enum(['worldbook', 'character']),
      label: worldbookEntityDisplayNameSchemaV1,
    }),
    draftMutationAddressSchemaV1.extend({
      type: z.literal('regex'),
      label: displayLabelSchema,
    }),
  ]),
);

const updateDraftEntryBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  entry: draftEntrySchemaV1,
});

export const updateDraftEntryBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftEntryBodyDataSchemaV1,
);

export const updateDraftEntryCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftEntryBodyDataSchemaV1.extend({
    draftId: workshopDraftIdSchema,
    entryId: entryIdSchema,
  }),
);

const convertDraftEntryBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  targetType: z.enum(['worldbook', 'character']),
});

export const convertDraftEntryBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  convertDraftEntryBodyDataSchemaV1,
);

export const convertDraftEntryCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  convertDraftEntryBodyDataSchemaV1.extend({
    draftId: workshopDraftIdSchema,
    entryId: entryIdSchema,
  }),
);

export const deleteDraftEntryBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationBodySchemaV1,
);

export const deleteDraftEntryCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationAddressSchemaV1.extend({ entryId: entryIdSchema }),
);

const deleteDraftEntriesBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  entryIds: z.array(entryIdSchema).min(1).refine(
    (entryIds) => new Set(entryIds).size === entryIds.length,
    'Entry identities must be unique',
  ),
});

export const deleteDraftEntriesBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  deleteDraftEntriesBodyDataSchemaV1,
);

export const deleteDraftEntriesCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  deleteDraftEntriesBodyDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
);

export const disableEntryRecursionBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationBodySchemaV1,
);

export const disableEntryRecursionCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationAddressSchemaV1,
);

const reorderDraftEntriesBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  worldbookOrder: z.array(entryIdSchema),
  regexOrder: z.array(entryIdSchema),
});

export const reorderDraftEntriesBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  reorderDraftEntriesBodyDataSchemaV1,
);

export const reorderDraftEntriesCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  reorderDraftEntriesBodyDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
);

const importDraftEntriesBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  mode: tavernJsonImportModeSchemaV1,
  entries: z.array(tavernJsonImportEntryCandidateSchemaV1)
    .min(1)
    .max(WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES),
});

export const importDraftEntriesBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  importDraftEntriesBodyDataSchemaV1,
);

export const importDraftEntriesCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  importDraftEntriesBodyDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
);

export const createdDraftEntrySchemaV1 = savedAuthoringDraftSchemaV1.extend({
  entryId: entryIdSchema,
});

export type CreateDraftEntryCommandV1 = z.infer<typeof createDraftEntryCommandSchemaV1>;
export type UpdateDraftEntryCommandV1 = z.infer<typeof updateDraftEntryCommandSchemaV1>;
export type ConvertDraftEntryCommandV1 = z.infer<typeof convertDraftEntryCommandSchemaV1>;
export type DeleteDraftEntryCommandV1 = z.infer<typeof deleteDraftEntryCommandSchemaV1>;
export type DeleteDraftEntriesCommandV1 = z.infer<typeof deleteDraftEntriesCommandSchemaV1>;
export type DisableEntryRecursionCommandV1 = z.infer<typeof disableEntryRecursionCommandSchemaV1>;
export type ReorderDraftEntriesCommandV1 = z.infer<typeof reorderDraftEntriesCommandSchemaV1>;
export type ImportDraftEntriesCommandV1 = z.infer<typeof importDraftEntriesCommandSchemaV1>;
export type CreatedDraftEntry = z.infer<typeof createdDraftEntrySchemaV1>;

export type DraftEntryIdentityFactory = Readonly<{
  entryId: () => string;
  regexId: () => string;
}>;

function blankWorldbook(localId: number, label: string) {
  return {
    id: localId,
    keys: [],
    secondary_keys: [],
    comment: label,
    content: '',
    constant: false,
    selective: false,
    insertion_order: 100,
    enabled: true,
    position: 'after_char' as const,
    use_regex: true as const,
    extensions: {
      position: 1,
      exclude_recursion: true,
      display_index: 0,
      probability: 100,
      useProbability: true,
      depth: 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: true,
      delay_until_recursion: false,
      scan_depth: null,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
      match_persona_description: false,
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    },
  };
}

function nextWorldbookLocalId(draft: ReadonlyAuthoringDraftDataV2): number {
  const ids = Object.values(draft.entries).flatMap((entry) => {
    if (entry.type === 'regex') return [];
    return [entry.content.worldbook.id];
  });
  const nextId = ids.length === 0 ? 0 : Math.max(...ids) + 1;
  return Number.isSafeInteger(nextId) ? nextId : nextAvailableWorldbookLocalId(new Set(ids));
}

function nextAvailableWorldbookLocalId(usedIds: ReadonlySet<number>): number {
  let candidate = 0;
  while (usedIds.has(candidate)) candidate += 1;
  if (!Number.isSafeInteger(candidate)) {
    throw new WorkshopAuthoringError(
      'ENTRY_IDENTITY_CHANGED',
      'No Workshop Worldbook identity is available',
    );
  }
  return candidate;
}

function importedWorldbookLocalId(
  sourceId: number,
  worldbookIds: Set<number>,
): number {
  const localId = worldbookIds.has(sourceId)
    ? nextAvailableWorldbookLocalId(worldbookIds)
    : sourceId;
  worldbookIds.add(localId);
  return localId;
}

function importedRegexLocalId(
  sourceId: string | null,
  regexIds: Set<string>,
  identities: DraftEntryIdentityFactory,
): string {
  if (sourceId !== null && !regexIds.has(sourceId)) {
    regexIds.add(sourceId);
    return sourceId;
  }
  const localId = draftRegexEntrySchemaV1.shape.id.parse(identities.regexId());
  if (regexIds.has(localId)) {
    throw new WorkshopAuthoringError(
      'ENTRY_IDENTITY_CHANGED',
      'Generated Regex identity already exists',
    );
  }
  regexIds.add(localId);
  return localId;
}

export type ImportedDraftEntries = Readonly<{
  draft: ReadonlyAuthoringDraftDataV2;
  createdEntryIds: readonly string[];
  deletedEntryIds: readonly string[];
}>;

export function importDraftEntries(
  current: ReadonlyAuthoringDraftDataV2,
  input: Readonly<{
    mode: TavernJsonImportModeV1;
    entries: readonly TavernJsonImportEntryCandidateV1[];
  }>,
  identities: DraftEntryIdentityFactory,
): ImportedDraftEntries {
  const replacing = input.mode === 'replace';
  const entries: Record<
    string,
    ReadonlyAuthoringDraftDataV2['entries'][string]
  > = replacing
    ? {}
    : { ...current.entries };
  const worldbookOrder = replacing ? [] : [...current.ordering.worldbookOrder];
  const regexOrder = replacing ? [] : [...current.ordering.regexOrder];
  const reservedEntryIds = new Set(Object.keys(current.entries));
  const worldbookIds = new Set<number>();
  const regexIds = new Set<string>();
  for (const entry of Object.values(entries)) {
    if (entry.type === 'regex') regexIds.add(entry.content.id);
    else worldbookIds.add(entry.content.worldbook.id);
  }

  const createdEntryIds: string[] = [];
  for (const candidate of input.entries) {
    const entryId = entryIdSchema.parse(identities.entryId());
    if (reservedEntryIds.has(entryId)) {
      throw new WorkshopAuthoringError(
        'ENTRY_IDENTITY_CHANGED',
        'Generated Entry identity already exists',
      );
    }
    reservedEntryIds.add(entryId);
    let entry: DraftEntryV1;
    if (candidate.type === 'worldbook') {
      const localId = importedWorldbookLocalId(candidate.sourceId, worldbookIds);
      entry = {
        type: 'worldbook',
        content: {
          displayName: deriveTavernWorldbookImportDisplayName(
            candidate.content.worldbook.comment,
          ),
          images: [],
          worldbook: { ...candidate.content.worldbook, id: localId },
        },
      };
    } else {
      const localId = importedRegexLocalId(candidate.sourceId, regexIds, identities);
      entry = {
        type: 'regex',
        content: { ...candidate.content, id: localId },
      };
    }
    entries[entryId] = entry;
    createdEntryIds.push(entryId);
    if (entry.type === 'regex') regexOrder.push(entryId);
    else worldbookOrder.push(entryId);
  }

  return Object.freeze({
    draft: {
      ...current,
      entries,
      ordering: {
        ...current.ordering,
        worldbookOrder,
        regexOrder,
      },
    },
    createdEntryIds: Object.freeze(createdEntryIds),
    deletedEntryIds: Object.freeze(replacing ? Object.keys(current.entries) : []),
  });
}

/** Default the current character name while preserving authored keywords. */
export function withDefaultCharacterNameKey(
  entry: DraftEntryV1,
): DraftEntryV1 {
  if (entry.type !== 'character') return entry;
  const name = entry.content.displayName.trim();
  const keys = new Set(entry.content.worldbook.keys);
  if (name) keys.add(name);
  const nextKeys = [...keys];
  if (
    nextKeys.length === entry.content.worldbook.keys.length
    && nextKeys.every((key, index) => key === entry.content.worldbook.keys[index])
  ) return entry;
  return {
    ...entry,
    content: {
      ...entry.content,
      worldbook: { ...entry.content.worldbook, keys: nextKeys },
    },
  };
}

/** Close recursive activation for one entry; Regex entries pass through unchanged. */
export function withEntryRecursionDisabled(entry: DraftEntryV1): DraftEntryV1 {
  if (entry.type === 'regex') return entry;
  const { exclude_recursion, prevent_recursion } = entry.content.worldbook.extensions;
  if (exclude_recursion === true && prevent_recursion === true) return entry;
  return {
    ...entry,
    content: {
      ...entry.content,
      worldbook: {
        ...entry.content.worldbook,
        extensions: {
          ...entry.content.worldbook.extensions,
          exclude_recursion: true,
          prevent_recursion: true,
        },
      },
    },
  };
}

export function createDraftEntry(
  current: ReadonlyAuthoringDraftDataV2,
  input: Readonly<{ type: z.infer<typeof draftEntryTypeSchemaV1>; label: string }>,
  identities: DraftEntryIdentityFactory,
): Readonly<{ draft: ReadonlyAuthoringDraftDataV2; entryId: string }> {
  const entryId = entryIdSchema.parse(identities.entryId());
  if (entryId in current.entries) {
    throw new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'Entry identity already exists');
  }
  const localId = nextWorldbookLocalId(current);
  const regexId = input.type === 'regex'
    ? z.uuidv4().parse(identities.regexId())
    : null;
  if (
    regexId !== null
    && Object.values(current.entries).some((entry) => (
      entry.type === 'regex' && entry.content.id === regexId
    ))
  ) {
    throw new WorkshopAuthoringError(
      'ENTRY_IDENTITY_CHANGED',
      'Generated Regex identity already exists',
    );
  }
  const entry: DraftEntryV1 = input.type !== 'regex'
    ? {
      type: input.type,
      content: {
        displayName: input.label,
        worldbook: blankWorldbook(localId, input.label),
        images: [],
      },
    }
      : {
        type: 'regex',
        content: {
          id: regexId!,
          scriptName: input.label,
          disabled: false,
          runOnEdit: false,
          findRegex: '',
          trimStrings: [],
          replaceString: '',
          placement: [],
          substituteRegex: 0,
          minDepth: null,
          maxDepth: null,
          markdownOnly: false,
          promptOnly: false,
        },
      };
  return Object.freeze({
    entryId,
    draft: {
      ...current,
      entries: { ...current.entries, [entryId]: withDefaultCharacterNameKey(entry) },
      ordering: {
        ...current.ordering,
        worldbookOrder: input.type === 'regex'
          ? current.ordering.worldbookOrder
          : [...current.ordering.worldbookOrder, entryId],
        regexOrder: input.type === 'regex'
          ? [...current.ordering.regexOrder, entryId]
          : current.ordering.regexOrder,
      },
    },
  });
}

export function updateDraftEntry(
  current: ReadonlyAuthoringDraftDataV2,
  entryId: string,
  nextEntry: DraftEntryV1,
): ReadonlyAuthoringDraftDataV2 {
  const currentEntry = current.entries[entryId];
  if (!currentEntry) {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  }
  const previousIdentity = projectDraftEntryPlatformIdentity(currentEntry);
  const nextIdentity = projectDraftEntryPlatformIdentity(nextEntry);
  if (
    previousIdentity.type !== nextIdentity.type
    || previousIdentity.localId !== nextIdentity.localId
  ) {
    throw new WorkshopAuthoringError(
      'ENTRY_IDENTITY_CHANGED',
      'Platform-managed entry identity cannot be changed',
    );
  }
  return {
    ...current,
    entries: { ...current.entries, [entryId]: nextEntry },
  };
}

export function convertDraftEntry(
  current: ReadonlyAuthoringDraftDataV2,
  entryId: string,
  conversion: Readonly<{ targetType: 'worldbook' | 'character' }>,
): ReadonlyAuthoringDraftDataV2 {
  const entry = current.entries[entryId];
  if (!entry) {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  }
  if (entry.type === 'regex' || entry.type === conversion.targetType) {
    throw new WorkshopAuthoringError(
      'ENTRY_CONVERSION_INVALID',
      'Only Worldbook and Character entries can convert to the other representation',
    );
  }

  const converted: DraftEntryV1 = {
    type: conversion.targetType,
    content: entry.content,
  };

  return {
    ...current,
    entries: { ...current.entries, [entryId]: withDefaultCharacterNameKey(converted) },
  };
}

export function deleteDraftEntry(
  current: ReadonlyAuthoringDraftDataV2,
  entryId: string,
): ReadonlyAuthoringDraftDataV2 {
  return deleteDraftEntries(current, [entryId]);
}

export function deleteDraftEntries(
  current: ReadonlyAuthoringDraftDataV2,
  entryIds: readonly string[],
): ReadonlyAuthoringDraftDataV2 {
  for (const entryId of entryIds) {
    if (!(entryId in current.entries)) {
      throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
    }
  }
  const deletedEntryIds = new Set(entryIds);
  const entries = { ...current.entries };
  for (const entryId of deletedEntryIds) delete entries[entryId];
  return {
    ...current,
    entries,
    ordering: {
      ...current.ordering,
      worldbookOrder: current.ordering.worldbookOrder.filter((id) => !deletedEntryIds.has(id)),
      regexOrder: current.ordering.regexOrder.filter((id) => !deletedEntryIds.has(id)),
    },
  };
}

/** Close recursive activation for every Worldbook and Character entry in one pass. */
export function disableDraftEntryRecursion(
  current: ReadonlyAuthoringDraftDataV2,
): Readonly<{ draft: ReadonlyAuthoringDraftDataV2; affectedEntryIds: readonly string[] }> {
  const affectedEntryIds: string[] = [];
  const entries: ReadonlyAuthoringDraftDataV2['entries'] = { ...current.entries };
  for (const [entryId, entry] of Object.entries(current.entries)) {
    const next = withEntryRecursionDisabled(entry);
    if (next === entry) continue;
    entries[entryId] = next;
    affectedEntryIds.push(entryId);
  }
  if (affectedEntryIds.length === 0) {
    return Object.freeze({ draft: current, affectedEntryIds: Object.freeze(affectedEntryIds) });
  }
  return Object.freeze({
    draft: { ...current, entries },
    affectedEntryIds: Object.freeze(affectedEntryIds),
  });
}

function hasExactMembers(
  proposed: readonly string[],
  expected: readonly string[],
): boolean {
  if (proposed.length !== expected.length) return false;
  const proposedSet = new Set(proposed);
  return proposedSet.size === proposed.length
    && expected.every((value) => proposedSet.has(value));
}

export function reorderDraftEntries(
  current: ReadonlyAuthoringDraftDataV2,
  ordering: Readonly<{ worldbookOrder: readonly string[]; regexOrder: readonly string[] }>,
): ReadonlyAuthoringDraftDataV2 {
  const worldbookIds = Object.entries(current.entries)
    .filter(([, entry]) => entry.type !== 'regex')
    .map(([entryId]) => entryId);
  const regexIds = Object.entries(current.entries)
    .filter(([, entry]) => entry.type === 'regex')
    .map(([entryId]) => entryId);
  if (
    !hasExactMembers(ordering.worldbookOrder, worldbookIds)
    || !hasExactMembers(ordering.regexOrder, regexIds)
  ) {
    throw new WorkshopAuthoringError(
      'ENTRY_ORDER_INVALID',
      'Entry ordering must exactly cover the current Draft entries',
    );
  }
  return {
    ...current,
    ordering: {
      ...current.ordering,
      worldbookOrder: [...ordering.worldbookOrder],
      regexOrder: [...ordering.regexOrder],
    },
  };
}
