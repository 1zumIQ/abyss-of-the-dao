import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  entryLabelSchema,
  draftEntrySchemaV1,
  entryIdSchema,
  projectDraftEntryPlatformIdentity,
  type ReadonlyAuthoringDraftData,
} from '@daoyuan/domain/mod-content';
import {
  byWorkshopEntryContentVersion,
  workshopEntryKindSchemaAt,
  workshopEntryOrderingShapeAt,
  workshopEntryUnion,
  type WorkshopDraftEntry,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopEntityEntry,
  WORKSHOP_ENTRY_ORDERING_KEYS,
  workshopEntryLocalId,
  workshopEntryOrderingKey,
  type WorkshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';

import {
  WorkshopAuthoringCommandSchemaVersion,
  WorkshopAuthoringError,
  savedAuthoringDraftSchemaV1,
  workshopDraftIdSchema,
} from './contracts';
import {
  tavernJsonImportEntryCandidateSchemaV1,
  tavernJsonImportModeSchemaV1,
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES,
  type TavernJsonImportEntryCandidateV2,
  type TavernJsonImportModeV1,
} from './tavern-json-import';
import {
  editorEntryKind,
  editorImportCandidateSchemaAt,
  type DraftEntryIdentityFactory,
} from '@daoyuan/editor/domain/kinds';

const draftMutationBodySchemaV1 = z.object({
  expectedRevision: z.number().int().nonnegative().safe(),
});
const draftMutationAddressSchemaV1 = draftMutationBodySchemaV1.extend({
  draftId: workshopDraftIdSchema,
});

/**
 * Entry command V2 names its entry-content version (`contentVersion`); its
 * kinds, entry bodies and entry orderings are that version's. V1 bodies keep
 * their meaning as entry-content 1: they cannot name a later kind and their
 * reorder leaves later orderings unchanged. Writers send V2.
 */
export const WorkshopAuthoringEntryCommandSchemaVersion = 2 as const;

const noAddress = {} as const;
const draftAddressShape = { draftId: workshopDraftIdSchema } as const;

const createEntityEntryDataSchemaV1 = draftMutationBodySchemaV1.extend({
  type: z.enum(['worldbook', 'character']),
  label: workshopDymodEntityDisplayNameSchemaV1,
});
const createRegexEntryDataSchemaV1 = draftMutationBodySchemaV1.extend({
  type: z.literal('regex'),
  label: entryLabelSchema,
});

/** Entity labels double as image names, so they keep the shorter entity limit. */
function createDraftEntryDataSchemaAt(version: WorkshopEntryContentVersion) {
  return draftMutationBodySchemaV1.extend({
    contentVersion: z.literal(version),
    type: workshopEntryKindSchemaAt(version),
    label: entryLabelSchema,
  }).superRefine((input, context) => {
    if (isWorkshopEntityEntry({ type: input.type }) && !workshopDymodEntityDisplayNameSchemaV1.safeParse(input.label).success) {
      context.addIssue({ code: 'custom', path: ['label'], message: 'Entity labels must fit the entity name limit' });
    }
  });
}

const createDraftEntryBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.discriminatedUnion('type', [createEntityEntryDataSchemaV1, createRegexEntryDataSchemaV1]),
);
const createDraftEntryBodySchemaV2 = createEnvelopeSchema(
  WorkshopAuthoringEntryCommandSchemaVersion,
  byWorkshopEntryContentVersion(createDraftEntryDataSchemaAt),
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
    byWorkshopEntryContentVersion((version) => createDraftEntryDataSchemaAt(version).safeExtend(draftAddressShape)),
  ),
]);

const updateDraftEntryBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  entry: draftEntrySchemaV1,
});
function updateDraftEntryDataSchemaAt<Address extends z.ZodRawShape>(
  version: WorkshopEntryContentVersion,
  address: Address,
) {
  return draftMutationBodySchemaV1.extend({
    ...address,
    contentVersion: z.literal(version),
    entry: workshopEntryUnion(version, 'draft'),
  });
}

export const updateDraftEntryBodySchema = z.union([
  createEnvelopeSchema(WorkshopAuthoringCommandSchemaVersion, updateDraftEntryBodyDataSchemaV1),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    byWorkshopEntryContentVersion((version) => updateDraftEntryDataSchemaAt(version, noAddress)),
  ),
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
    byWorkshopEntryContentVersion((version) => updateDraftEntryDataSchemaAt(version, entryAddressShape)),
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

const reorderDraftEntriesBodyDataSchemaV1 = draftMutationBodySchemaV1.extend(workshopEntryOrderingShapeAt(1));
/** V2 reorders the entry orderings of its entry-content version. */
function reorderDraftEntriesDataSchemaAt<Address extends z.ZodRawShape>(
  version: WorkshopEntryContentVersion,
  address: Address,
) {
  return draftMutationBodySchemaV1.extend({
    ...address,
    contentVersion: z.literal(version),
    ...workshopEntryOrderingShapeAt<WorkshopEntryContentVersion>(version),
  });
}

export const reorderDraftEntriesBodySchema = z.union([
  createEnvelopeSchema(WorkshopAuthoringCommandSchemaVersion, reorderDraftEntriesBodyDataSchemaV1),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    byWorkshopEntryContentVersion((version) => reorderDraftEntriesDataSchemaAt(version, noAddress)),
  ),
]);

export const reorderDraftEntriesCommandSchema = z.union([
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    reorderDraftEntriesBodyDataSchemaV1.extend(draftAddressShape),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    byWorkshopEntryContentVersion((version) => reorderDraftEntriesDataSchemaAt(version, draftAddressShape)),
  ),
]);

const importDraftEntriesBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  mode: tavernJsonImportModeSchemaV1,
  entries: z.array(tavernJsonImportEntryCandidateSchemaV1)
    .min(1)
    .max(WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES),
});
function importDraftEntriesDataSchemaAt<Address extends z.ZodRawShape>(
  version: WorkshopEntryContentVersion,
  address: Address,
) {
  return importDraftEntriesBodyDataSchemaV1.extend({
    ...address,
    contentVersion: z.literal(version),
    entries: z.array(editorImportCandidateSchemaAt(version))
      .min(1)
      .max(WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES),
  });
}

export const importDraftEntriesBodySchema = z.union([
  createEnvelopeSchema(WorkshopAuthoringCommandSchemaVersion, importDraftEntriesBodyDataSchemaV1),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    byWorkshopEntryContentVersion((version) => importDraftEntriesDataSchemaAt(version, noAddress)),
  ),
]);

export const importDraftEntriesCommandSchema = z.union([
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    importDraftEntriesBodyDataSchemaV1.extend(draftAddressShape),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    byWorkshopEntryContentVersion((version) => importDraftEntriesDataSchemaAt(version, draftAddressShape)),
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

export type { DraftEntryIdentityFactory };

type ImportedDraftEntries = Readonly<{
  draft: ReadonlyAuthoringDraftData;
  createdEntryIds: readonly string[];
  deletedEntryIds: readonly string[];
}>;

export function importDraftEntries(
  current: ReadonlyAuthoringDraftData,
  input: Readonly<{
    mode: TavernJsonImportModeV1;
    entries: readonly TavernJsonImportEntryCandidateV2[];
  }>,
  identities: DraftEntryIdentityFactory,
): ImportedDraftEntries {
  const replacing = input.mode === 'replace';
  const entries: Record<
    string,
    ReadonlyAuthoringDraftData['entries'][string]
  > = replacing
    ? {}
    : { ...current.entries };
  const ordering = Object.fromEntries(WORKSHOP_ENTRY_ORDERING_KEYS.map((key) => [
    key,
    replacing ? [] : [...current.ordering[key]],
  ])) as Record<WorkshopEntryOrderingKey, string[]>;
  const reservedEntryIds = new Set(Object.keys(current.entries));
  const usedLocalIds = new Set<number | string>();
  for (const entry of Object.values(entries)) {
    const localId = workshopEntryLocalId(entry);
    if (localId !== null) usedLocalIds.add(localId);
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
    const entry: WorkshopDraftEntry = editorEntryKind(candidate.type)
      .importCandidate!(candidate, { usedLocalIds, identities });
    entries[entryId] = entry;
    createdEntryIds.push(entryId);
    ordering[workshopEntryOrderingKey(entry.type)].push(entryId);
  }

  return Object.freeze({
    draft: {
      ...current,
      entries,
      ordering: { ...current.ordering, ...ordering },
    },
    createdEntryIds: Object.freeze(createdEntryIds),
    deletedEntryIds: Object.freeze(replacing ? Object.keys(current.entries) : []),
  });
}

/** Fills the fields the Editor derives from others, such as a character's name keyword. */
export function withDerivedEntryFields(entry: WorkshopDraftEntry): WorkshopDraftEntry {
  return editorEntryKind(entry.type).withDerivedFields?.(entry) ?? entry;
}

/** Close recursive activation for one entry; Regex and Script entries pass through unchanged. */
export function withEntryRecursionDisabled<Entry extends WorkshopDraftEntry>(entry: Entry): Entry {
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

export function createDraftEntry(
  current: ReadonlyAuthoringDraftData,
  input: Readonly<{ type: WorkshopDraftEntry['type']; label: string }>,
  identities: DraftEntryIdentityFactory,
): Readonly<{ draft: ReadonlyAuthoringDraftData; entryId: string }> {
  const entryId = entryIdSchema.parse(identities.entryId());
  if (entryId in current.entries) {
    throw new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'Entry identity already exists');
  }
  const entry = editorEntryKind(input.type).create({ current, label: input.label, identities });
  const orderingKey = workshopEntryOrderingKey(input.type);
  return Object.freeze({
    entryId,
    draft: {
      ...current,
      entries: { ...current.entries, [entryId]: withDerivedEntryFields(entry) },
      ordering: {
        ...current.ordering,
        [orderingKey]: [...current.ordering[orderingKey], entryId],
      },
    },
  });
}

export function updateDraftEntry(
  current: ReadonlyAuthoringDraftData,
  entryId: string,
  nextEntry: WorkshopDraftEntry,
): ReadonlyAuthoringDraftData {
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
  current: ReadonlyAuthoringDraftData,
  entryId: string,
  conversion: Readonly<{ targetType: 'worldbook' | 'character' }>,
): ReadonlyAuthoringDraftData {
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

  const converted: WorkshopDraftEntry = {
    type: conversion.targetType,
    content: entry.content,
  };

  return {
    ...current,
    entries: { ...current.entries, [entryId]: withDerivedEntryFields(converted) },
  };
}

export function deleteDraftEntries(
  current: ReadonlyAuthoringDraftData,
  entryIds: readonly string[],
): ReadonlyAuthoringDraftData {
  for (const entryId of entryIds) {
    if (!(entryId in current.entries)) {
      throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
    }
  }
  const deletedEntryIds = new Set(entryIds);
  const entries = { ...current.entries };
  for (const entryId of deletedEntryIds) delete entries[entryId];
  const ordering = { ...current.ordering };
  for (const key of WORKSHOP_ENTRY_ORDERING_KEYS) {
    ordering[key] = current.ordering[key].filter((id) => !deletedEntryIds.has(id));
  }
  return { ...current, entries, ordering };
}

/** Close recursive activation for every Worldbook and Character entry in one pass. */
export function disableDraftEntryRecursion(
  current: ReadonlyAuthoringDraftData,
): Readonly<{ draft: ReadonlyAuthoringDraftData; affectedEntryIds: readonly string[] }> {
  const affectedEntryIds: string[] = [];
  const entries: ReadonlyAuthoringDraftData['entries'] = { ...current.entries };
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
 * Each given ordering must exactly cover its own entries. An ordering the
 * command's entry-content version lacks is absent and stays unchanged.
 */
export function reorderDraftEntries(
  current: ReadonlyAuthoringDraftData,
  requested: Readonly<Partial<Record<WorkshopEntryOrderingKey, readonly string[]>>>,
): ReadonlyAuthoringDraftData {
  const ordering = { ...current.ordering };
  for (const key of WORKSHOP_ENTRY_ORDERING_KEYS) {
    const proposed = requested[key];
    if (proposed === undefined) continue;
    const expected = Object.entries(current.entries)
      .filter(([, entry]) => workshopEntryOrderingKey(entry.type) === key)
      .map(([entryId]) => entryId);
    if (!hasExactMembers(proposed, expected)) {
      throw new WorkshopAuthoringError(
        'ENTRY_ORDER_INVALID',
        'Entry ordering must exactly cover the current Draft entries',
      );
    }
    ordering[key] = [...proposed];
  }
  return { ...current, ordering };
}
