import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  entryLabelSchema,
  draftEntrySchemaV1,
  draftEntrySchemaV3,
  draftRegexEntrySchemaV1,
  entryIdSchema,
  isWorkshopEntityEntry,
  projectDraftEntryPlatformIdentity,
  workshopEntryOrderingKey,
  worldbookEntityDisplayNameSchemaV1,
  type DraftEntryV3,
  type ReadonlyAuthoringDraftDataV3,
} from '@daoyuan/domain/mod-content';

import {
  WorkshopAuthoringCommandSchemaVersion,
  WorkshopAuthoringError,
  savedAuthoringDraftSchemaV1,
  workshopDraftIdSchema,
} from './contracts';
import {
  deriveTavernWorldbookImportDisplayName,
  tavernJsonImportEntryCandidateSchemaV1,
  tavernJsonImportEntryCandidateSchemaV2,
  tavernJsonImportModeSchemaV1,
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES,
  type TavernJsonImportEntryCandidateV2,
  type TavernJsonImportModeV1,
} from './tavern-json-import';

const draftMutationBodySchemaV1 = z.object({
  expectedRevision: z.number().int().nonnegative().safe(),
});
const draftMutationAddressSchemaV1 = draftMutationBodySchemaV1.extend({
  draftId: workshopDraftIdSchema,
});

/**
 * Entry command V2 adds Tavern Helper script entries (create, update, import)
 * and the script ordering. V1 bodies keep their meaning: they cannot name a
 * script and their reorder leaves the script order unchanged. Writers send V2.
 */
export const WorkshopAuthoringEntryCommandSchemaVersion = 2 as const;

const createEntityEntryDataSchemaV1 = draftMutationBodySchemaV1.extend({
  type: z.enum(['worldbook', 'character']),
  label: worldbookEntityDisplayNameSchemaV1,
});
const createRegexEntryDataSchemaV1 = draftMutationBodySchemaV1.extend({
  type: z.literal('regex'),
  label: entryLabelSchema,
});
const createScriptEntryDataSchemaV2 = draftMutationBodySchemaV1.extend({
  type: z.literal('script'),
  label: entryLabelSchema,
});

const createDraftEntryBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.discriminatedUnion('type', [createEntityEntryDataSchemaV1, createRegexEntryDataSchemaV1]),
);
const createDraftEntryBodySchemaV2 = createEnvelopeSchema(
  WorkshopAuthoringEntryCommandSchemaVersion,
  z.discriminatedUnion('type', [
    createEntityEntryDataSchemaV1,
    createRegexEntryDataSchemaV1,
    createScriptEntryDataSchemaV2,
  ]),
);
export const createDraftEntryBodySchema = z.union([
  createDraftEntryBodySchemaV1,
  createDraftEntryBodySchemaV2,
]);

export const createDraftEntryCommandSchema = z.union([
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    z.discriminatedUnion('type', [
      createEntityEntryDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
      createRegexEntryDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
    ]),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    z.discriminatedUnion('type', [
      createEntityEntryDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
      createRegexEntryDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
      createScriptEntryDataSchemaV2.extend({ draftId: workshopDraftIdSchema }),
    ]),
  ),
]);

const updateDraftEntryBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  entry: draftEntrySchemaV1,
});
const updateDraftEntryBodyDataSchemaV2 = draftMutationBodySchemaV1.extend({
  entry: draftEntrySchemaV3,
});

export const updateDraftEntryBodySchema = z.union([
  createEnvelopeSchema(WorkshopAuthoringCommandSchemaVersion, updateDraftEntryBodyDataSchemaV1),
  createEnvelopeSchema(WorkshopAuthoringEntryCommandSchemaVersion, updateDraftEntryBodyDataSchemaV2),
]);

const entryAddressShape = {
  draftId: workshopDraftIdSchema,
  entryId: entryIdSchema,
} as const;

export const updateDraftEntryCommandSchema = z.union([
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    updateDraftEntryBodyDataSchemaV1.extend(entryAddressShape),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    updateDraftEntryBodyDataSchemaV2.extend(entryAddressShape),
  ),
]);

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
const reorderDraftEntriesBodyDataSchemaV2 = reorderDraftEntriesBodyDataSchemaV1.extend({
  scriptOrder: z.array(entryIdSchema),
});

export const reorderDraftEntriesBodySchema = z.union([
  createEnvelopeSchema(WorkshopAuthoringCommandSchemaVersion, reorderDraftEntriesBodyDataSchemaV1),
  createEnvelopeSchema(WorkshopAuthoringEntryCommandSchemaVersion, reorderDraftEntriesBodyDataSchemaV2),
]);

export const reorderDraftEntriesCommandSchema = z.union([
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    reorderDraftEntriesBodyDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    reorderDraftEntriesBodyDataSchemaV2.extend({ draftId: workshopDraftIdSchema }),
  ),
]);

const importDraftEntriesBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  mode: tavernJsonImportModeSchemaV1,
  entries: z.array(tavernJsonImportEntryCandidateSchemaV1)
    .min(1)
    .max(WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES),
});
const importDraftEntriesBodyDataSchemaV2 = importDraftEntriesBodyDataSchemaV1.extend({
  entries: z.array(tavernJsonImportEntryCandidateSchemaV2)
    .min(1)
    .max(WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES),
});

export const importDraftEntriesBodySchema = z.union([
  createEnvelopeSchema(WorkshopAuthoringCommandSchemaVersion, importDraftEntriesBodyDataSchemaV1),
  createEnvelopeSchema(WorkshopAuthoringEntryCommandSchemaVersion, importDraftEntriesBodyDataSchemaV2),
]);

export const importDraftEntriesCommandSchema = z.union([
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    importDraftEntriesBodyDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    importDraftEntriesBodyDataSchemaV2.extend({ draftId: workshopDraftIdSchema }),
  ),
]);

export const createdDraftEntrySchemaV1 = savedAuthoringDraftSchemaV1.extend({
  entryId: entryIdSchema,
});

export type CreateDraftEntryCommand = z.infer<typeof createDraftEntryCommandSchema>;
export type UpdateDraftEntryCommand = z.infer<typeof updateDraftEntryCommandSchema>;
export type ConvertDraftEntryCommandV1 = z.infer<typeof convertDraftEntryCommandSchemaV1>;
export type DeleteDraftEntryCommandV1 = z.infer<typeof deleteDraftEntryCommandSchemaV1>;
export type DeleteDraftEntriesCommandV1 = z.infer<typeof deleteDraftEntriesCommandSchemaV1>;
export type DisableEntryRecursionCommandV1 = z.infer<typeof disableEntryRecursionCommandSchemaV1>;
export type ReorderDraftEntriesCommand = z.infer<typeof reorderDraftEntriesCommandSchema>;
export type ImportDraftEntriesCommand = z.infer<typeof importDraftEntriesCommandSchema>;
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

function nextWorldbookLocalId(draft: ReadonlyAuthoringDraftDataV3): number {
  const ids = Object.values(draft.entries).flatMap((entry) => (
    isWorkshopEntityEntry(entry) ? [entry.content.worldbook.id] : []
  ));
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

type ImportedDraftEntries = Readonly<{
  draft: ReadonlyAuthoringDraftDataV3;
  createdEntryIds: readonly string[];
  deletedEntryIds: readonly string[];
}>;

export function importDraftEntries(
  current: ReadonlyAuthoringDraftDataV3,
  input: Readonly<{
    mode: TavernJsonImportModeV1;
    entries: readonly TavernJsonImportEntryCandidateV2[];
  }>,
  identities: DraftEntryIdentityFactory,
): ImportedDraftEntries {
  const replacing = input.mode === 'replace';
  const entries: Record<
    string,
    ReadonlyAuthoringDraftDataV3['entries'][string]
  > = replacing
    ? {}
    : { ...current.entries };
  const worldbookOrder = replacing ? [] : [...current.ordering.worldbookOrder];
  const regexOrder = replacing ? [] : [...current.ordering.regexOrder];
  const scriptOrder = replacing ? [] : [...current.ordering.scriptOrder];
  const reservedEntryIds = new Set(Object.keys(current.entries));
  const worldbookIds = new Set<number>();
  const regexIds = new Set<string>();
  for (const entry of Object.values(entries)) {
    if (entry.type === 'regex') regexIds.add(entry.content.id);
    else if (isWorkshopEntityEntry(entry)) worldbookIds.add(entry.content.worldbook.id);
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
    let entry: DraftEntryV3;
    if (candidate.type === 'script') {
      // The native script ID was dropped at import; it is never an identity.
      entry = { type: 'script', content: candidate.content };
    } else if (candidate.type === 'worldbook') {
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
    if (entry.type === 'script') scriptOrder.push(entryId);
    else if (entry.type === 'regex') regexOrder.push(entryId);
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
        scriptOrder,
      },
    },
    createdEntryIds: Object.freeze(createdEntryIds),
    deletedEntryIds: Object.freeze(replacing ? Object.keys(current.entries) : []),
  });
}

/** Default the current character name while preserving authored keywords. */
export function withDefaultCharacterNameKey<Entry extends DraftEntryV3>(entry: Entry): Entry {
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

/** Close recursive activation for one entry; Regex and Script entries pass through unchanged. */
export function withEntryRecursionDisabled<Entry extends DraftEntryV3>(entry: Entry): Entry {
  if (!isWorkshopEntityEntry(entry)) return entry;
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

/** Native Tavern Helper defaults for a new script (`src/type/scripts.ts`). */
function blankScript(name: string): Extract<DraftEntryV3, { type: 'script' }>['content'] {
  return {
    name,
    enabled: false,
    content: '',
    info: '',
    button: { enabled: true, buttons: [] },
    data: {},
    export_with: { data: true, button: true },
  };
}

export function createDraftEntry(
  current: ReadonlyAuthoringDraftDataV3,
  input: Readonly<{ type: DraftEntryV3['type']; label: string }>,
  identities: DraftEntryIdentityFactory,
): Readonly<{ draft: ReadonlyAuthoringDraftDataV3; entryId: string }> {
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
  const entry: DraftEntryV3 = input.type === 'script'
    ? { type: 'script', content: blankScript(input.label) }
    : input.type !== 'regex'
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
  const orderingKey = workshopEntryOrderingKey(input.type);
  return Object.freeze({
    entryId,
    draft: {
      ...current,
      entries: { ...current.entries, [entryId]: withDefaultCharacterNameKey(entry) },
      ordering: {
        ...current.ordering,
        [orderingKey]: [...current.ordering[orderingKey], entryId],
      },
    },
  });
}

export function updateDraftEntry(
  current: ReadonlyAuthoringDraftDataV3,
  entryId: string,
  nextEntry: DraftEntryV3,
): ReadonlyAuthoringDraftDataV3 {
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
  current: ReadonlyAuthoringDraftDataV3,
  entryId: string,
  conversion: Readonly<{ targetType: 'worldbook' | 'character' }>,
): ReadonlyAuthoringDraftDataV3 {
  const entry = current.entries[entryId];
  if (!entry) {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  }
  if (!isWorkshopEntityEntry(entry) || entry.type === conversion.targetType) {
    throw new WorkshopAuthoringError(
      'ENTRY_CONVERSION_INVALID',
      'Only Worldbook and Character entries can convert to the other representation',
    );
  }

  const converted: DraftEntryV3 = {
    type: conversion.targetType,
    content: entry.content,
  };

  return {
    ...current,
    entries: { ...current.entries, [entryId]: withDefaultCharacterNameKey(converted) },
  };
}

export function deleteDraftEntries(
  current: ReadonlyAuthoringDraftDataV3,
  entryIds: readonly string[],
): ReadonlyAuthoringDraftDataV3 {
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
      scriptOrder: current.ordering.scriptOrder.filter((id) => !deletedEntryIds.has(id)),
    },
  };
}

/** Close recursive activation for every Worldbook and Character entry in one pass. */
export function disableDraftEntryRecursion(
  current: ReadonlyAuthoringDraftDataV3,
): Readonly<{ draft: ReadonlyAuthoringDraftDataV3; affectedEntryIds: readonly string[] }> {
  const affectedEntryIds: string[] = [];
  const entries: ReadonlyAuthoringDraftDataV3['entries'] = { ...current.entries };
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

/**
 * Each ordering must exactly cover its own entries. An absent script order is
 * the shipped V1 command meaning: the script order stays unchanged.
 */
export function reorderDraftEntries(
  current: ReadonlyAuthoringDraftDataV3,
  ordering: Readonly<{
    worldbookOrder: readonly string[];
    regexOrder: readonly string[];
    scriptOrder?: readonly string[];
  }>,
): ReadonlyAuthoringDraftDataV3 {
  const idsOf = (key: 'worldbookOrder' | 'regexOrder' | 'scriptOrder') => Object.entries(current.entries)
    .filter(([, entry]) => workshopEntryOrderingKey(entry.type) === key)
    .map(([entryId]) => entryId);
  if (
    !hasExactMembers(ordering.worldbookOrder, idsOf('worldbookOrder'))
    || !hasExactMembers(ordering.regexOrder, idsOf('regexOrder'))
    || (ordering.scriptOrder !== undefined
      && !hasExactMembers(ordering.scriptOrder, idsOf('scriptOrder')))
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
      scriptOrder: [...(ordering.scriptOrder ?? current.ordering.scriptOrder)],
    },
  };
}
