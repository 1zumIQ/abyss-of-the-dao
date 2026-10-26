'use client';
import { savedAuthoringDraftSchemaV1 } from '@daoyuan/editor/domain/contracts';
import {
  workshopAuthoringOpeningPresetsReadModelSchemaV1,
  type WorkshopAuthoringOpeningPresetsReadModelV1,
} from '@daoyuan/editor/authoring/domain/editor-read-model';

import { draftPath, jsonRequest, requestData } from './request';

export type OpeningPresetsValue = Pick<WorkshopAuthoringOpeningPresetsReadModelV1, 'openingPresets' | 'openingPresetOrder'>;

export function getOpeningPresets(draftId: string): Promise<WorkshopAuthoringOpeningPresetsReadModelV1> {
  return requestData(draftPath(draftId, '/opening-presets'), workshopAuthoringOpeningPresetsReadModelSchemaV1);
}

export function saveOpeningPresets(draftId: string, expectedRevision: number, value: OpeningPresetsValue) {
  return requestData(
    draftPath(draftId, '/opening-presets'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', { schemaVersion: 2, data: { expectedRevision, ...value } }),
  );
}
