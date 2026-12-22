'use client';
import {
  savedAuthoringDraftSchemaV1,
} from '@daoyuan/editor/domain/contracts';
import {
  workshopAuthoringReadmeReadModelSchemaV1,
  type WorkshopAuthoringReadmeReadModelV1,
} from '@daoyuan/editor/authoring/domain';

import type { DraftSectionSaveResult } from '../state/draft-mutation-coordinator';
import {
  authoring,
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
    authoring('get_readme'),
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
    authoring('updateReadme'),
    jsonRequest('PUT', {
      schemaVersion: 1,
      data: { expectedRevision, readme },
    }),
  );
}
