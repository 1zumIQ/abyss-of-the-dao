'use client';
import {
  savedAuthoringDraftSchemaV1,
} from '@daoyuan/editor/domain/contracts';
import {
  createdDraftEntrySchemaV1,
  WorkshopAuthoringEntryCommandSchemaVersion,
} from '@daoyuan/editor/domain/entry-mutations';
import {
  type TavernJsonImportEntryCandidateV2,
  type TavernJsonImportModeV1,
} from '@daoyuan/editor/domain/tavern-json-import';
import {
  workshopAuthoringEntryListCodec,
  workshopAuthoringEntryReadModelCodec,
  type WorkshopAuthoringEntryListV2,
  type WorkshopAuthoringEntryReadModelV2,
} from '@daoyuan/editor/authoring/domain/editor-read-model';
import type { DraftEntryV3 } from '@daoyuan/domain/mod-content';

import type { DraftSectionSaveResult } from '../state/draft-mutation-coordinator';
import {
  draftPath,
  encoded,
  jsonRequest,
  requestData,
  requestVersionedData,
} from './request';

export function getEntryList(
  draftId: string,
): Promise<WorkshopAuthoringEntryListV2> {
  return requestVersionedData(
    draftPath(draftId, '/entries'),
    workshopAuthoringEntryListCodec.decodedSchema.transform(({ data }) => data),
  );
}

export function getEntry(
  draftId: string,
  entryId: string,
): Promise<WorkshopAuthoringEntryReadModelV2> {
  return requestVersionedData(
    draftPath(draftId, `/entries/${encoded(entryId)}`),
    workshopAuthoringEntryReadModelCodec.decodedSchema.transform(({ data }) => data),
  );
}

export function createEntry(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  type: DraftEntryV3['type'];
  label: string;
}>) {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entries'),
    createdDraftEntrySchemaV1,
    jsonRequest('POST', { schemaVersion: WorkshopAuthoringEntryCommandSchemaVersion, data }),
  );
}

export function importEntries(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  mode: TavernJsonImportModeV1;
  entries: readonly TavernJsonImportEntryCandidateV2[];
}>): Promise<DraftSectionSaveResult> {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entries/import'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('POST', { schemaVersion: WorkshopAuthoringEntryCommandSchemaVersion, data }),
  );
}

export function updateEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
  entry: DraftEntryV3;
}>): Promise<DraftSectionSaveResult> {
  const { draftId, entryId, ...data } = input;
  return requestData(
    draftPath(draftId, `/entries/${encoded(entryId)}`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: WorkshopAuthoringEntryCommandSchemaVersion, data }),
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
    jsonRequest('DELETE', { schemaVersion: 1, data }),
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
    jsonRequest('POST', { schemaVersion: 1, data }),
  );
}

export function convertEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
  targetType: 'worldbook' | 'character';
}>): Promise<DraftSectionSaveResult> {
  const { draftId, entryId, ...data } = input;
  return requestData(
    draftPath(draftId, `/entries/${encoded(entryId)}/conversion`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('POST', { schemaVersion: 1, data }),
  );
}

export function reorderEntries(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  worldbookOrder: readonly string[];
  regexOrder: readonly string[];
  scriptOrder: readonly string[];
}>): Promise<DraftSectionSaveResult> {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entry-order'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: WorkshopAuthoringEntryCommandSchemaVersion, data }),
  );
}
