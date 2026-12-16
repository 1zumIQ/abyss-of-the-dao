import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import type {
  AuthoringDraftEntry,
  ReadonlyAuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import {
  workshopEntryLocalId,
  workshopEntryOrderingKey,
  type WorkshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import {
  isWorkshopEntryResourceReference,
  type EntryContentSourceV1,
  type WorkshopEntryResourceKind,
  type WorkshopEntryResourceMetadata,
  type WorkshopEntryResourceReference,
  regexLocalIdSchema,
} from '@daoyuan/domain/entry-content/resource';

import { WorkshopAuthoringError } from './contracts';
import { isAddedEntry } from './entry-operations';
import type { DraftEntryIdentityFactory } from '@daoyuan/editor/domain/kinds';

function referenceOf(
  type: WorkshopEntryResourceKind,
  metadata: Pick<WorkshopEntryResourceMetadata, 'name' | 'enabled'>,
  localId: string | null,
  source: EntryContentSourceV1,
): WorkshopEntryResourceReference & Readonly<{ operation: 'add' }> {
  return type === 'regex'
    ? { type, operation: 'add', name: metadata.name, enabled: metadata.enabled, localId: localId!, source }
    : { type, operation: 'add', name: metadata.name, enabled: metadata.enabled, source };
}

type CreatedResourceEntryInput = Readonly<{
  type: WorkshopEntryResourceKind;
  metadata: WorkshopEntryResourceMetadata;
  source: EntryContentSourceV1;
}>;

/**
 * Appends a new Regex/script entry bound to an attached resource. Metadata is
 * seeded from the imported native object; an imported Regex ID is kept when
 * the Draft does not use it, as Tavern JSON import keeps it.
 */
export function attachCreatedResourceEntry(
  current: ReadonlyAuthoringDraftData,
  input: CreatedResourceEntryInput,
  identities: DraftEntryIdentityFactory,
): Readonly<{ draft: ReadonlyAuthoringDraftData; entryId: string }> {
  const { draft, entryIds } = attachCreatedResourceEntries(current, [input], identities);
  return Object.freeze({ entryId: entryIds[0]!, draft });
}

/**
 * Appends Regex/script entries in input order, as consecutive
 * {@link attachCreatedResourceEntry} calls would, copying the Draft once.
 * A collision, also with an entry earlier in the batch, throws before any
 * Draft is returned.
 */
export function attachCreatedResourceEntries(
  current: ReadonlyAuthoringDraftData,
  inputs: readonly CreatedResourceEntryInput[],
  identities: DraftEntryIdentityFactory,
): Readonly<{ draft: ReadonlyAuthoringDraftData; entryIds: readonly string[] }> {
  const entries: Record<string, AuthoringDraftEntry> = { ...current.entries };
  const ordering: Partial<Record<WorkshopEntryOrderingKey, string[]>> = {};
  // Built on the first Regex only; script-only batches never scan the Draft.
  let usedLocalIds: Set<number | string | null> | undefined;
  const entryIds: string[] = [];
  for (const input of inputs) {
    const entryId = entryIdSchema.parse(identities.entryId());
    if (entryId in entries) {
      throw new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'Entry identity already exists');
    }
    let localId: string | null = null;
    if (input.type === 'regex') {
      usedLocalIds ??= new Set(Object.values(entries).filter(isAddedEntry).map((entry) => workshopEntryLocalId(entry)));
      const imported = input.metadata.localId === null
        ? null
        : regexLocalIdSchema.safeParse(input.metadata.localId);
      localId = imported?.success && !usedLocalIds.has(imported.data)
        ? imported.data
        : regexLocalIdSchema.parse(identities.regexId());
      if (usedLocalIds.has(localId)) {
        throw new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'Generated Regex identity already exists');
      }
      usedLocalIds.add(localId);
    }
    entries[entryId] = referenceOf(input.type, input.metadata, localId, input.source) as AuthoringDraftEntry;
    const orderingKey = workshopEntryOrderingKey(input.type);
    (ordering[orderingKey] ??= [...current.ordering[orderingKey]]).push(entryId);
    entryIds.push(entryId);
  }
  return Object.freeze({
    entryIds: Object.freeze(entryIds),
    draft: {
      ...current,
      entries,
      ordering: { ...current.ordering, ...ordering },
    },
  });
}

/**
 * Rebinds an existing Regex/script entry to a replacement resource of the same
 * kind. Identity, metadata and position stay; changing metadata remains an
 * explicit metadata operation.
 */
export function replaceResourceEntrySource(
  current: ReadonlyAuthoringDraftData,
  entryId: string,
  input: Readonly<{ type: WorkshopEntryResourceKind; source: EntryContentSourceV1 }>,
): ReadonlyAuthoringDraftData {
  const entry = current.entries[entryId];
  if (!entry) {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  }
  if (!isWorkshopEntryResourceReference(entry) || entry.type !== input.type) {
    throw new WorkshopAuthoringError(
      'ENTRY_IDENTITY_CHANGED',
      'A replacement resource must have the entry kind',
    );
  }
  return {
    ...current,
    entries: {
      ...current.entries,
      [entryId]: { ...(entry as WorkshopEntryResourceReference), source: input.source } as AuthoringDraftEntry,
    },
  };
}
