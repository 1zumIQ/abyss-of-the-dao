import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import type {
  AuthoringDraftEntry,
  ReadonlyAuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import { workshopEntryLocalId, workshopEntryOrderingKey } from '@daoyuan/domain/entry-content/facts';
import {
  isWorkshopEntryResourceReference,
  type EntryContentSourceV1,
  type WorkshopEntryResourceKind,
  type WorkshopEntryResourceMetadata,
  type WorkshopEntryResourceReference,
  regexLocalIdSchema,
} from '@daoyuan/domain/entry-content/resource';

import { WorkshopAuthoringError } from './contracts';
import type { DraftEntryIdentityFactory } from '@daoyuan/editor/domain/kinds';

function referenceOf(
  type: WorkshopEntryResourceKind,
  metadata: Pick<WorkshopEntryResourceMetadata, 'name' | 'enabled'>,
  localId: string | null,
  source: EntryContentSourceV1,
): WorkshopEntryResourceReference {
  return type === 'regex'
    ? { type, name: metadata.name, enabled: metadata.enabled, localId: localId!, source }
    : { type, name: metadata.name, enabled: metadata.enabled, source };
}

/**
 * Appends a new Regex/script entry bound to an attached resource. Metadata is
 * seeded from the imported native object; an imported Regex ID is kept when
 * the Draft does not use it, as Tavern JSON import keeps it.
 */
export function attachCreatedResourceEntry(
  current: ReadonlyAuthoringDraftData,
  input: Readonly<{
    type: WorkshopEntryResourceKind;
    metadata: WorkshopEntryResourceMetadata;
    source: EntryContentSourceV1;
  }>,
  identities: DraftEntryIdentityFactory,
): Readonly<{ draft: ReadonlyAuthoringDraftData; entryId: string }> {
  const entryId = entryIdSchema.parse(identities.entryId());
  if (entryId in current.entries) {
    throw new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'Entry identity already exists');
  }
  let localId: string | null = null;
  if (input.type === 'regex') {
    const used = new Set(Object.values(current.entries).map((entry) => workshopEntryLocalId(entry)));
    const imported = input.metadata.localId === null
      ? null
      : regexLocalIdSchema.safeParse(input.metadata.localId);
    localId = imported?.success && !used.has(imported.data)
      ? imported.data
      : regexLocalIdSchema.parse(identities.regexId());
    if (used.has(localId)) {
      throw new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'Generated Regex identity already exists');
    }
  }
  const orderingKey = workshopEntryOrderingKey(input.type);
  return Object.freeze({
    entryId,
    draft: {
      ...current,
      entries: {
        ...current.entries,
        [entryId]: referenceOf(input.type, input.metadata, localId, input.source) as AuthoringDraftEntry,
      },
      ordering: { ...current.ordering, [orderingKey]: [...current.ordering[orderingKey], entryId] },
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
