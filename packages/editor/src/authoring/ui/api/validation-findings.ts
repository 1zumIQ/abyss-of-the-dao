'use client';
import {
  workshopAuthoringValidationFindingsPageSchemaV1,
  type WorkshopAuthoringValidationFindingsPageV1,
} from '@daoyuan/editor/authoring/domain/editor-read-model';

import { draftPath, requestData } from './request';

export function getValidationFindings(
  draftId: string,
  offset = 0,
): Promise<WorkshopAuthoringValidationFindingsPageV1> {
  return requestData(
    `${draftPath(draftId, '/validation-findings')}?offset=${offset}`,
    workshopAuthoringValidationFindingsPageSchemaV1,
  );
}
