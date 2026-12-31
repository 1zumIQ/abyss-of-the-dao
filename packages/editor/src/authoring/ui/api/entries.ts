'use client';
import {
  savedAuthoringDraftSchemaV1,
} from '@daoyuan/editor/domain/contracts';
import {
  createdDraftEntrySchemaV1,
  WorkshopAuthoringEntryCommandSchemaVersion,
  type TavernJsonImportModeV1,
} from '@daoyuan/editor/domain/entry-mutations';
import { editedDraftEntriesSchema, type DraftEntryEdits } from '@daoyuan/editor/domain/entry-edits';
import type { EntryContentCreateAttachmentV1 } from '@daoyuan/domain/assets/entry-content';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { EditorImportCandidate } from '@daoyuan/editor/domain/kinds';
import {
  workshopAuthoringEntryListCodec,
  workshopAuthoringEntryReadModelCodec,
  workshopAuthoringEntrySourceCodec,
  type WorkshopAuthoringEntrySource,
  type WorkshopAuthoringEntryList,
  type WorkshopAuthoringEntryReadModel,
} from '@daoyuan/editor/authoring/domain';

import type { DraftSectionSaveResult } from '../state/draft-mutation-coordinator';
import {
  authoring,
  draftPath,
  encoded,
  jsonRequest,
  requestData,
  requestEnvelope,
} from './request';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, type WorkshopDraftAddedEntry, type WorkshopDraftReplacementEntry } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryOrderingKey } from '@daoyuan/domain/entry-content/facts';

/** Entry commands carry the entry-content version their kinds and bodies belong to. */
function tagged<Data extends object>(data: Data) {
  return { ...data, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION };
}

export function getEntryList(
  draftId: string,
): Promise<WorkshopAuthoringEntryList> {
  return requestEnvelope(
    draftPath(draftId, '/entries'),
    workshopAuthoringEntryListCodec.decodedSchema.transform(({ data }) => data),
    authoring('get_entry_list'),
  );
}

export function getEntry(
  draftId: string,
  entryId: string,
): Promise<WorkshopAuthoringEntryReadModel> {
  return requestEnvelope(
    draftPath(draftId, `/entries/${encoded(entryId)}`),
    workshopAuthoringEntryReadModelCodec.decodedSchema.transform(({ data }) => data),
    authoring('get_entry'),
  );
}

type ReplacementEdit = Readonly<{
  ownerVersion: string;
  entry: WorkshopDraftReplacementEntry;
}>;

export function createEntry(input: Readonly<{
  draftId: string;
  expectedRevision: number;
} & (ReplacementEdit | { type: WorkshopEntityEntryKind; label: string })>) {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entries'),
    createdDraftEntrySchemaV1,
    authoring('create_entry'),
    jsonRequest('POST', { schemaVersion: WorkshopAuthoringEntryCommandSchemaVersion, data: tagged(data) }),
  );
}

/**
 * Imports inline Tavern entries and creates Regex/script entries from ready
 * uploads, all in one Draft revision or not at all.
 */
export function importEntries(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  mode: TavernJsonImportModeV1;
  entries: readonly EditorImportCandidate[];
  resourceAttachments?: readonly EntryContentCreateAttachmentV1[];
}>): Promise<DraftSectionSaveResult> {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entries/import'),
    savedAuthoringDraftSchemaV1,
    authoring('importEntries'),
    jsonRequest('POST', { schemaVersion: WorkshopAuthoringEntryCommandSchemaVersion, data: tagged(data) }),
  );
}

export function updateEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
} & (ReplacementEdit | { entry: WorkshopDraftAddedEntry })>): Promise<DraftSectionSaveResult> {
  const { draftId, entryId, ...data } = input;
  return requestData(
    draftPath(draftId, `/entries/${encoded(entryId)}`),
    savedAuthoringDraftSchemaV1,
    authoring('updateEntry'),
    jsonRequest('PUT', { schemaVersion: WorkshopAuthoringEntryCommandSchemaVersion, data: tagged(data) }),
  );
}

export function deleteEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
}>): Promise<DraftSectionSaveResult> {
  const { draftId, entryId, ...data } = input;
  return requestData(
    draftPath(draftId, `/entries/${encoded(entryId)}`),
    savedAuthoringDraftSchemaV1,
    authoring('deleteEntry'),
    jsonRequest('DELETE', { schemaVersion: 1, data }),
  );
}

export function deleteEntries(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  entryIds: readonly string[];
}>): Promise<DraftSectionSaveResult> {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entries'),
    savedAuthoringDraftSchemaV1,
    authoring('deleteEntries'),
    jsonRequest('DELETE', { schemaVersion: 1, data }),
  );
}

/** Changes and deletes entries in one revision, or answers with every reason why nothing was saved. */
export function editEntries(input: Readonly<{
  draftId: string;
  expectedRevision: number;
} & DraftEntryEdits>) {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entries'),
    editedDraftEntriesSchema,
    authoring('editEntries'),
    jsonRequest('PATCH', { schemaVersion: WorkshopAuthoringEntryCommandSchemaVersion, data: tagged(data) }),
  );
}

export function disableEntryRecursion(input: Readonly<{
  draftId: string;
  expectedRevision: number;
}>): Promise<DraftSectionSaveResult> {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entries/recursion'),
    savedAuthoringDraftSchemaV1,
    authoring('disableEntryRecursion'),
    jsonRequest('POST', { schemaVersion: 1, data }),
  );
}

export function convertEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
  targetType: WorkshopEntityEntryKind;
}>): Promise<DraftSectionSaveResult> {
  const { draftId, entryId, ...data } = input;
  return requestData(
    draftPath(draftId, `/entries/${encoded(entryId)}/conversion`),
    savedAuthoringDraftSchemaV1,
    authoring('convertEntry'),
    jsonRequest('POST', { schemaVersion: 1, data }),
  );
}

export function reorderEntries(input: Readonly<{
  draftId: string;
  expectedRevision: number;
} & Record<WorkshopEntryOrderingKey, readonly string[]>>): Promise<DraftSectionSaveResult> {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entry-order'),
    savedAuthoringDraftSchemaV1,
    authoring('reorderEntries'),
    jsonRequest('PUT', { schemaVersion: WorkshopAuthoringEntryCommandSchemaVersion, data: tagged(data) }),
  );
}

/** Changes a Regex/script entry's name or default switch without touching its resource. */
export function updateEntryMetadata(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
  name?: string;
  enabled?: boolean;
}>): Promise<DraftSectionSaveResult> {
  const { draftId, entryId, ...data } = input;
  return requestData(
    draftPath(draftId, `/entries/${encoded(entryId)}/metadata`),
    savedAuthoringDraftSchemaV1,
    authoring('updateEntryMetadata'),
    jsonRequest('PATCH', { schemaVersion: WorkshopAuthoringEntryCommandSchemaVersion, data }),
  );
}

/** Reads a Regex/script entry's materialized native source, read-only. */
export function getEntrySource(
  draftId: string,
  entryId: string,
): Promise<WorkshopAuthoringEntrySource> {
  return requestEnvelope(
    draftPath(draftId, `/entries/${encoded(entryId)}/source`),
    workshopAuthoringEntrySourceCodec.decodedSchema.transform(({ data }) => data),
    authoring('get_entry_source'),
  );
}
