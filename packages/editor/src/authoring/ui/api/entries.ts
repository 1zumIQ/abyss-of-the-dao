'use client';
import {
  savedAuthoringDraftSchemaV1,
} from '@daoyuan/editor/domain/contracts';
import {
  createdDraftEntrySchemaV1,
} from '@daoyuan/editor/domain/entry-mutations';
import {
  type TavernJsonImportEntryCandidateV1,
  type TavernJsonImportModeV1,
} from '@daoyuan/editor/domain/tavern-json-import';
import {
  workshopAuthoringEntryListSchemaV1,
  workshopAuthoringEntryReadModelSchemaV1,
  type WorkshopAuthoringEntryListV1,
  type WorkshopAuthoringEntryReadModelV1,
} from '@daoyuan/editor/authoring/domain/editor-read-model';
import type { DraftEntryV1 } from '@daoyuan/domain/mod-content';

import type { DraftSectionSaveResult } from '../state/draft-mutation-coordinator';
import {
  draftPath,
  encoded,
  jsonRequest,
  requestData,
} from './request';

export function getEntryList(
  draftId: string,
): Promise<WorkshopAuthoringEntryListV1> {
  return requestData(
    draftPath(draftId, '/entries'),
    workshopAuthoringEntryListSchemaV1,
  );
}

export function getEntry(
  draftId: string,
  entryId: string,
): Promise<WorkshopAuthoringEntryReadModelV1> {
  return requestData(
    draftPath(draftId, `/entries/${encoded(entryId)}`),
    workshopAuthoringEntryReadModelSchemaV1,
  );
}

export function createEntry(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  type: 'worldbook' | 'character' | 'regex';
  label: string;
}>) {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entries'),
    createdDraftEntrySchemaV1,
    jsonRequest('POST', { schemaVersion: 1, data }),
  );
}

export function importEntries(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  mode: TavernJsonImportModeV1;
  entries: readonly TavernJsonImportEntryCandidateV1[];
}>): Promise<DraftSectionSaveResult> {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entries/import'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('POST', { schemaVersion: 1, data }),
  );
}

export function updateEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
  entry: DraftEntryV1;
}>): Promise<DraftSectionSaveResult> {
  const { draftId, entryId, ...data } = input;
  return requestData(
    draftPath(draftId, `/entries/${encoded(entryId)}`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: 1, data }),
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
}>): Promise<DraftSectionSaveResult> {
  const { draftId, ...data } = input;
  return requestData(
    draftPath(draftId, '/entry-order'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: 1, data }),
  );
}
