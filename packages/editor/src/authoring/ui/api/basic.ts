'use client';
import {
  savedAuthoringDraftSchemaV1,
} from '@daoyuan/editor/domain/contracts';
import {
  workshopAuthoringEditorBasicSchemaV1,
  type WorkshopAuthoringEditorBasicV1,
} from '@daoyuan/editor/authoring/domain';

import type { DraftSectionSaveResult } from '../state/draft-mutation-coordinator';
import {
  authoring,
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
    authoring('get_editor_basic'),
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
    authoring('updateBasic'),
    jsonRequest('PUT', {
      schemaVersion: 1,
      data: { expectedRevision, ...value },
    }),
  );
}
