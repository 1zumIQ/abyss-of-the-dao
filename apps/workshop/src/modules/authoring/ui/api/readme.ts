'use client';

import {
  savedAuthoringDraftSchemaV1,
} from '@/modules/authoring/domain/contracts';
import {
  workshopAuthoringReadmeReadModelSchemaV1,
  type WorkshopAuthoringReadmeReadModelV1,
} from '@/modules/authoring/domain/editor-read-model';

import type { DraftSectionSaveResult } from '../state/draft-mutation-coordinator';
import {
  draftPath,
  jsonRequest,
  requestData,
} from './request';

export function getReadmeSection(
  draftId: string,
): Promise<WorkshopAuthoringReadmeReadModelV1> {
  return requestData(
    draftPath(draftId, '/readme'),
    workshopAuthoringReadmeReadModelSchemaV1,
  );
}

export function saveReadmeSection(
  draftId: string,
  expectedRevision: number,
  readme: string | null,
): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(draftId, '/readme'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', {
      schemaVersion: 1,
      data: { draftId, expectedRevision, readme },
    }),
  );
}
