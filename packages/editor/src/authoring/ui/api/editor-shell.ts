'use client';
import {
  workshopAuthoringEditorReadModelSchemaV1,
  type WorkshopAuthoringEditorReadModelV1,
} from '@daoyuan/editor/authoring/domain/editor-read-model';

import { draftPath, requestData } from './request';

export function getEditorShell(
  draftId: string,
): Promise<WorkshopAuthoringEditorReadModelV1> {
  return requestData(
    draftPath(draftId, '/editor'),
    workshopAuthoringEditorReadModelSchemaV1,
  );
}
