'use client';
import {
  savedAuthoringDraftSchemaV1,
} from '@daoyuan/editor/domain/contracts';
import {
  workshopAuthoringEditorBasicSchemaV1,
  type WorkshopAuthoringEditorBasicV1,
} from '@daoyuan/editor/authoring/domain';
import type { AuthoringDraftBasicValue } from '@daoyuan/domain/mod-content/draft';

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

/** The editable value of a basic read, without its Draft address and save time. */
export function basicSectionValue(
  { version, displayName, summary, tags }: WorkshopAuthoringEditorBasicV1,
): AuthoringDraftBasicValue {
  return { version, displayName, summary, tags };
}

export function saveBasicSection(
  draftId: string,
  expectedRevision: number,
  value: AuthoringDraftBasicValue,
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
