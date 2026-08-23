'use client';

import {
  savedAuthoringDraftSchemaV1,
} from '@/modules/authoring/domain/contracts';
import {
  createdDraftEntrySchemaV1,
  type TavernJsonImportEntryCandidateV1,
  type TavernJsonImportModeV1,
} from '@/modules/authoring/domain';
import {
  workshopAuthoringEntryListSchemaV1,
  workshopAuthoringEntryReadModelSchemaV1,
  type WorkshopAuthoringEntryListV1,
  type WorkshopAuthoringEntryReadModelV1,
} from '@/modules/authoring/domain/editor-read-model';
import type { DraftEntryV1 } from '@/modules/content/domain';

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
  return requestData(
    draftPath(input.draftId, '/entries'),
    createdDraftEntrySchemaV1,
    jsonRequest('POST', { schemaVersion: 1, data: input }),
  );
}

export function importEntries(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  mode: TavernJsonImportModeV1;
  entries: readonly TavernJsonImportEntryCandidateV1[];
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, '/entries/import'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('POST', { schemaVersion: 1, data: input }),
  );
}

export function updateEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
  entry: DraftEntryV1;
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, `/entries/${encoded(input.entryId)}`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: 1, data: input }),
  );
}

export function deleteEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, `/entries/${encoded(input.entryId)}`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('DELETE', { schemaVersion: 1, data: input }),
  );
}

export function convertEntry(input: Readonly<{
  draftId: string;
  entryId: string;
  expectedRevision: number;
  targetType: 'worldbook' | 'character';
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, `/entries/${encoded(input.entryId)}/conversion`),
    savedAuthoringDraftSchemaV1,
    jsonRequest('POST', { schemaVersion: 1, data: input }),
  );
}

export function reorderEntries(input: Readonly<{
  draftId: string;
  expectedRevision: number;
  worldbookOrder: readonly string[];
  regexOrder: readonly string[];
}>): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(input.draftId, '/entry-order'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: 1, data: input }),
  );
}
