import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  projectDraftEntryPlatformIdentity,
  WORKSHOP_LOCAL_JSON_MAX_ENTRIES,
} from '@daoyuan/domain/mod-content';
import {
  workshopEntryLabelSchema,
  workshopEntryTextSchema,
} from '@daoyuan/domain/dymod/content-text';
import {
  draftEntrySchemaV1,
  type AuthoringDraftEntry,
  type ReadonlyAuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import {
  byWorkshopEntryContentVersion,
  workshopDraftEntrySchema,
  type WorkshopDraftReplacementEntry,
  workshopEntityEntryKindSchemaAt,
  workshopEntryKindSchemaAt,
  workshopEntryOrderingShapeAt,
  workshopEntryUnion,
  withWorkshopEntryOperations,
  type WorkshopDraftAddedEntry,
  type WorkshopDraftEntry,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopEntryResourceKind,
  isWorkshopEntryResourceReference,
  type WorkshopEntryResourceReference,
} from '@daoyuan/domain/entry-content/resource';
import {
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  WORKSHOP_ENTRY_ORDERING_KEYS,
  workshopEntryLocalId,
  workshopEntryOrderingKey,
  type WorkshopEntityEntryKind,
  type WorkshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import { entryContentCreateAttachmentSchemaV1 } from '@daoyuan/domain/assets/entry-content';

import {
  WorkshopAuthoringCommandSchemaVersion,
  WorkshopAuthoringError,
  savedAuthoringDraftSchemaV1,
  workshopDraftIdSchema,
} from './contracts';
import { isAddedEntityEntry, isAddedEntry } from './entry-operations';
import {
  tavernJsonImportEntryCandidateSchemaV1,
  tavernJsonImportModeSchemaV1,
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
 * reorder leaves later orderings unchanged.
 *
 * V3 moves Regex/script content to resources: its create, update and import
 * bodies carry only Worldbook/Character content, and Regex/script entries
 * change through resource attachment and the metadata command. A V3 import
 * names its Regex/script entries as ready uploads it attaches atomically. V1/V2 bodies
 * that name a Regex/script body are rejected explicitly rather than ignored.
 * Writers send V3. Entry content 4 also admits a replacement of any kind
 * with the exact owner version used for editing.
 */
export const WorkshopAuthoringEntryCommandSchemaVersion = 3 as const;
const WorkshopAuthoringEntryCommandSchemaVersionV2 = 2 as const;

/** Inline-content kinds of an entry-content version, as V3 bodies admit. */
function inlineEntryKindSchemaAt(version: WorkshopEntryContentVersion) {
  const kinds = workshopEntryKindSchemaAt(version);
  return kinds.exclude(kinds.options.filter(isWorkshopEntryResourceKind) as never);
}

function requireInlineEntryKind(type: string): void {
  if (isWorkshopEntryResourceKind(type)) {
    throw new WorkshopAuthoringError(
      'ENTRY_CONTENT_RESOURCE_REQUIRED',
      'Regex and script entries are created and replaced from uploaded resources',
    );
  }
}

const noAddress = {} as const;
const draftAddressShape = { draftId: workshopDraftIdSchema } as const;

const createEntityEntryDataSchemaV1 = draftMutationBodySchemaV1.extend({
  type: workshopEntityEntryKindSchemaAt(1),
  label: workshopDymodEntityDisplayNameSchemaV1,
});
const createRegexEntryDataSchemaV1 = draftMutationBodySchemaV1.extend({
  type: z.literal('regex'),
  label: workshopEntryLabelSchema,
});

/** Entity labels double as image names, so they keep the shorter entity limit. */
function createDraftEntryDataSchemaAt(version: WorkshopEntryContentVersion) {
  return draftMutationBodySchemaV1.extend({
    contentVersion: z.literal(version),
    type: workshopEntryKindSchemaAt(version),
    label: workshopEntryLabelSchema,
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
  WorkshopAuthoringEntryCommandSchemaVersionV2,
  byWorkshopEntryContentVersion(createDraftEntryDataSchemaAt),
);
function createInlineDraftEntryDataSchemaAt(version: WorkshopEntryContentVersion) {
  return draftMutationBodySchemaV1.extend({
    contentVersion: z.literal(version),
    type: inlineEntryKindSchemaAt(version),
    entry: z.never().optional(),
    label: workshopDymodEntityDisplayNameSchemaV1,
  });
}
// Both POST and PUT carry the same replacement entry. The version selects
// the original for this edit only and never becomes a Draft field.
const replacementData = z.strictObject({
  ...draftMutationBodySchemaV1.shape,
  contentVersion: z.literal(4),
  ownerVersion: packageVersionSchema,
  entry: workshopDraftEntrySchema.refine(
    (entry): entry is WorkshopDraftReplacementEntry => isWorkshopReplacementEntry(entry),
    'Only a replacement has an original owner version',
  ),
});
const replacementBody = createEnvelopeSchema(WorkshopAuthoringEntryCommandSchemaVersion, replacementData);

const createDraftEntryBodySchemaV3 = createEnvelopeSchema(
  WorkshopAuthoringEntryCommandSchemaVersion,
  byWorkshopEntryContentVersion(createInlineDraftEntryDataSchemaAt),
);
export const createDraftEntryBodySchema = z.union([
  replacementBody,
  createDraftEntryBodySchemaV1,
  createDraftEntryBodySchemaV2,
  createDraftEntryBodySchemaV3,
]);

export const createDraftEntryCommandSchema = z.union([
  createEnvelopeSchema(WorkshopAuthoringEntryCommandSchemaVersion, replacementData.extend(draftAddressShape)),
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    z.discriminatedUnion('type', [
      createEntityEntryDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
      createRegexEntryDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
    ]),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersionV2,
    byWorkshopEntryContentVersion((version) => createDraftEntryDataSchemaAt(version).safeExtend(draftAddressShape)),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    byWorkshopEntryContentVersion((version) => createInlineDraftEntryDataSchemaAt(version).safeExtend(draftAddressShape)),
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
    entry: workshopEntryUnion(version, 'draft').refine(entry => !isWorkshopReplacementEntry(entry),
      'A replacement requires its exact owner version'),
  });
}

/** V3 replaces only inline Worldbook/Character content. */
function updateInlineDraftEntryDataSchemaAt<Address extends z.ZodRawShape>(
  version: WorkshopEntryContentVersion,
  address: Address,
) {
  return updateDraftEntryDataSchemaAt(version, address).refine(
    (input) => !isWorkshopEntryResourceKind((input as { entry: { type: string } }).entry.type),
    { path: ['entry', 'type'], message: 'Regex and script content changes by replacing its resource' },
  );
}

export const updateDraftEntryBodySchema = z.union([
  replacementBody,
  createEnvelopeSchema(WorkshopAuthoringCommandSchemaVersion, updateDraftEntryBodyDataSchemaV1),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersionV2,
    byWorkshopEntryContentVersion((version) => updateDraftEntryDataSchemaAt(version, noAddress)),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    byWorkshopEntryContentVersion((version) => updateInlineDraftEntryDataSchemaAt(version, noAddress) as never),
  ),
]);

const entryAddressShape = {
  draftId: workshopDraftIdSchema,
  entryId: entryIdSchema,
} as const;

export const updateDraftEntryCommandSchema = z.union([
  createEnvelopeSchema(WorkshopAuthoringEntryCommandSchemaVersion, replacementData.extend(entryAddressShape)),
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    updateDraftEntryBodyDataSchemaV1.extend(entryAddressShape),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersionV2,
    byWorkshopEntryContentVersion((version) => updateDraftEntryDataSchemaAt(version, entryAddressShape)),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    byWorkshopEntryContentVersion((version) => updateInlineDraftEntryDataSchemaAt(version, entryAddressShape) as never),
  ),
]);

/**
 * A Regex/script name while it is a Draft: the same text a Draft reference
 * admits, so a saved or imported name can always be saved again. Submission
 * validates the released form.
 */
export const draftEntryMetadataNameSchema = workshopEntryTextSchema;

/** V3 metadata of a Regex/script entry; its resource is neither read nor rewritten. */
const updateDraftEntryMetadataDataSchemaV3 = draftMutationBodySchemaV1.extend({
  name: draftEntryMetadataNameSchema.optional(),
  enabled: z.boolean().optional(),
}).refine(
  ({ name, enabled }) => name !== undefined || enabled !== undefined,
  'A metadata update must change the name or the default switch',
);

export const updateDraftEntryMetadataBodySchemaV3 = createEnvelopeSchema(
  WorkshopAuthoringEntryCommandSchemaVersion,
  updateDraftEntryMetadataDataSchemaV3,
);

export const updateDraftEntryMetadataCommandSchemaV3 = createEnvelopeSchema(
  WorkshopAuthoringEntryCommandSchemaVersion,
  draftMutationBodySchemaV1.extend({
    ...entryAddressShape,
    name: draftEntryMetadataNameSchema.optional(),
    enabled: z.boolean().optional(),
  }).refine(
    ({ name, enabled }) => name !== undefined || enabled !== undefined,
    'A metadata update must change the name or the default switch',
  ),
);

const convertDraftEntryBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  targetType: workshopEntityEntryKindSchemaAt(1),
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

/** A V3 reorder has the V2 shape. */
export const reorderDraftEntriesBodySchema = z.union([
  createEnvelopeSchema(WorkshopAuthoringCommandSchemaVersion, reorderDraftEntriesBodyDataSchemaV1),
  ...[WorkshopAuthoringEntryCommandSchemaVersionV2, WorkshopAuthoringEntryCommandSchemaVersion].map((schemaVersion) => (
    createEnvelopeSchema(
      schemaVersion,
      byWorkshopEntryContentVersion((version) => reorderDraftEntriesDataSchemaAt(version, noAddress)),
    )
  )),
]);

export const reorderDraftEntriesCommandSchema = z.union([
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    reorderDraftEntriesBodyDataSchemaV1.extend(draftAddressShape),
  ),
  ...[WorkshopAuthoringEntryCommandSchemaVersionV2, WorkshopAuthoringEntryCommandSchemaVersion].map((schemaVersion) => (
    createEnvelopeSchema(
      schemaVersion,
      byWorkshopEntryContentVersion((version) => reorderDraftEntriesDataSchemaAt(version, draftAddressShape)),
    )
  )),
]);

const importDraftEntriesBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  mode: tavernJsonImportModeSchemaV1,
  entries: z.array(tavernJsonImportEntryCandidateSchemaV1)
    .min(1)
    .max(WORKSHOP_LOCAL_JSON_MAX_ENTRIES),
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
      .max(WORKSHOP_LOCAL_JSON_MAX_ENTRIES),
  });
}

/**
 * V3 imports inline Worldbook/Character candidates and creates Regex/script
 * entries from ready uploads (`resourceAttachments`, in file order) in the
 * same command: a replacement clears the old entries and attaches every
 * upload in one Draft revision, or changes nothing.
 */
function importInlineDraftEntriesDataSchemaAt<Address extends z.ZodRawShape>(
  version: WorkshopEntryContentVersion,
  address: Address,
) {
  return importDraftEntriesDataSchemaAt(version, address).extend({
    entries: z.array(editorImportCandidateSchemaAt(version)).max(WORKSHOP_LOCAL_JSON_MAX_ENTRIES),
    resourceAttachments: z.array(entryContentCreateAttachmentSchemaV1)
      .max(WORKSHOP_LOCAL_JSON_MAX_ENTRIES)
      .default([]),
  }).superRefine((input, context) => {
    const { entries, resourceAttachments } = input as unknown as Readonly<{
      entries: readonly { type: string }[];
      resourceAttachments: readonly { uploadIntentId: string }[];
    }>;
    if (entries.some((entry) => isWorkshopEntryResourceKind(entry.type))) {
      context.addIssue({
        code: 'custom',
        path: ['entries'],
        message: 'Regex and script entries are imported as uploaded resources',
      });
    }
    const total = entries.length + resourceAttachments.length;
    if (total < 1 || total > WORKSHOP_LOCAL_JSON_MAX_ENTRIES) {
      context.addIssue({
        code: 'custom',
        path: ['entries'],
        message: 'An import has between one and the maximum number of entries',
      });
    }
    if (new Set(resourceAttachments.map((item) => item.uploadIntentId)).size !== resourceAttachments.length) {
      context.addIssue({
        code: 'custom',
        path: ['resourceAttachments'],
        message: 'An upload is attached once',
      });
    }
  });
}

export const importDraftEntriesBodySchema = z.union([
  createEnvelopeSchema(WorkshopAuthoringCommandSchemaVersion, importDraftEntriesBodyDataSchemaV1),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersionV2,
    byWorkshopEntryContentVersion((version) => importDraftEntriesDataSchemaAt(version, noAddress)),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    byWorkshopEntryContentVersion((version) => importInlineDraftEntriesDataSchemaAt(version, noAddress) as never),
  ),
]);

export const importDraftEntriesCommandSchema = z.union([
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    importDraftEntriesBodyDataSchemaV1.extend(draftAddressShape),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersionV2,
    byWorkshopEntryContentVersion((version) => importDraftEntriesDataSchemaAt(version, draftAddressShape)),
  ),
  createEnvelopeSchema(
    WorkshopAuthoringEntryCommandSchemaVersion,
    byWorkshopEntryContentVersion((version) => importInlineDraftEntriesDataSchemaAt(version, draftAddressShape) as never),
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
export type UpdateDraftEntryMetadataCommandV3 = z.infer<typeof updateDraftEntryMetadataCommandSchemaV3>;
export type CreatedDraftEntry = z.infer<typeof createdDraftEntrySchemaV1>;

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
    if (!isAddedEntry(entry)) continue;
    const localId = workshopEntryLocalId(entry);
    if (localId !== null) usedLocalIds.add(localId);
  }

  for (const candidate of input.entries) requireInlineEntryKind(candidate.type);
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
    const entry = editorEntryKind(candidate.type)
      .importCandidate!(candidate, { usedLocalIds, identities }) as AuthoringDraftEntry;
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

/**
 * Fills the fields the Editor derives from others, such as a character's name
 * keyword. A replacement passes through: its identifying fields are locked.
 */
export function withDerivedEntryFields<Entry extends WorkshopDraftEntry>(entry: Entry): Entry {
  if (!isAddedEntry(entry)) return entry;
  return (editorEntryKind(entry.type).withDerivedFields?.(entry as never) as Entry | undefined) ?? entry;
}

/**
 * Close recursive activation for one entry. Regex and Script entries pass
 * through unchanged, and so do replacements: the target's activation is
 * edited in the replacement form, where it becomes part of the patch.
 */
export function withEntryRecursionDisabled<Entry extends WorkshopDraftEntry | AuthoringDraftEntry>(entry: Entry): Entry {
  if (!isAddedEntityEntry(entry)) return entry;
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
  input: Readonly<{ type: WorkshopDraftAddedEntry['type']; label: string }>,
  identities: DraftEntryIdentityFactory,
): Readonly<{ draft: ReadonlyAuthoringDraftData; entryId: string }> {
  requireInlineEntryKind(input.type);
  const entryId = entryIdSchema.parse(identities.entryId());
  if (entryId in current.entries) {
    throw new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'Entry identity already exists');
  }
  const entry = editorEntryKind(input.type).create!({ current, label: input.label, identities }) as AuthoringDraftEntry;
  const orderingKey = workshopEntryOrderingKey(input.type);
  return Object.freeze({
    entryId,
    draft: {
      ...current,
      entries: { ...current.entries, [entryId]: withDerivedEntryFields(entry as WorkshopDraftEntry) as AuthoringDraftEntry },
      ordering: {
        ...current.ordering,
        [orderingKey]: [...current.ordering[orderingKey], entryId],
      },
    },
  });
}

/**
 * Replaces the body of an addition. An entry of a command version without
 * operations is an addition. Replacements use the checked original instead.
 */
export function updateDraftEntry(
  current: ReadonlyAuthoringDraftData,
  entryId: string,
  requestedEntry: UpdateDraftEntryCommand['data']['entry'],
): ReadonlyAuthoringDraftData {
  const currentEntry = current.entries[entryId];
  if (!currentEntry) {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  }
  const nextEntry = withWorkshopEntryOperations({ [entryId]: requestedEntry as object })[entryId]! as WorkshopDraftEntry;
  if (isWorkshopReplacementEntry(currentEntry) || isWorkshopReplacementEntry(nextEntry)) {
    throw new WorkshopAuthoringError(
      'ENTRY_CONVERSION_INVALID',
      'An entry cannot change its operation',
    );
  }
  requireInlineEntryKind(currentEntry.type);
  requireInlineEntryKind(nextEntry.type);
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
    entries: { ...current.entries, [entryId]: nextEntry as AuthoringDraftEntry },
  };
}

/**
 * Changes a Regex/script entry's effective name or default switch. The
 * reference owns this metadata, so the resource is neither read nor written.
 */
export function updateDraftEntryMetadata(
  current: ReadonlyAuthoringDraftData,
  entryId: string,
  patch: Readonly<{ name?: string; enabled?: boolean }>,
): ReadonlyAuthoringDraftData {
  const entry = current.entries[entryId];
  if (!entry) {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  }
  if (!isWorkshopEntryResourceReference(entry)) {
    throw new WorkshopAuthoringError(
      'ENTRY_CONVERSION_INVALID',
      'Only Regex and script entries change through the metadata command',
    );
  }
  const reference = entry as WorkshopEntryResourceReference;
  return {
    ...current,
    entries: {
      ...current.entries,
      [entryId]: {
        ...reference,
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.enabled === undefined ? {} : { enabled: patch.enabled }),
      } as AuthoringDraftEntry,
    },
  };
}

export function convertDraftEntry(
  current: ReadonlyAuthoringDraftData,
  entryId: string,
  conversion: Readonly<{ targetType: WorkshopEntityEntryKind }>,
): ReadonlyAuthoringDraftData {
  const entry = current.entries[entryId];
  if (!entry) {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  }
  if (!isAddedEntityEntry(entry) || entry.type === conversion.targetType) {
    throw new WorkshopAuthoringError(
      'ENTRY_CONVERSION_INVALID',
      'Only Worldbook and Character entries can convert to the other representation',
    );
  }

  // Conversion carries the common entity fields. A newly converted
  // Character starts with the same pool defaults as a new Character.
  const { displayName, worldbook, images } = entry.content;
  const converted = {
    type: conversion.targetType,
    operation: 'add',
    content: { displayName, worldbook, images },
  } as WorkshopDraftEntry;

  return {
    ...current,
    entries: { ...current.entries, [entryId]: withDerivedEntryFields(converted) as AuthoringDraftEntry },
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
    // A replacement has no ordering slot: its target keeps its owner's placement.
    const expected = Object.entries(current.entries)
      .filter(([, entry]) => isAddedEntry(entry) && workshopEntryOrderingKey(entry.type) === key)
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
