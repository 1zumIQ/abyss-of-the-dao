'use client';
import {
  savedAuthoringDraftSchemaV1,
} from '@daoyuan/editor/domain/contracts';
import {
  workshopAuthoringEditorBasicSchemaV1,
  type WorkshopAuthoringEditorBasicV1,
} from '@daoyuan/editor/authoring/domain/editor-read-model';

import type { DraftSectionSaveResult } from '../state/draft-mutation-coordinator';
import {
  draftPath,
  jsonRequest,
  requestData,
} from './request';

export function getBasicSection(
  draftId: string,
): Promise<WorkshopAuthoringEditorBasicV1> {
  return requestData(
    draftPath(draftId, '/basic'),
    workshopAuthoringEditorBasicSchemaV1,
  );
}

export function saveBasicSection(
  draftId: string,
  expectedRevision: number,
  value: Pick<
    WorkshopAuthoringEditorBasicV1,
    'version' | 'displayName' | 'summary' | 'tags'
  >,
): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(draftId, '/basic'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', {
      schemaVersion: 1,
      data: { expectedRevision, ...value },
    }),
  );
}
