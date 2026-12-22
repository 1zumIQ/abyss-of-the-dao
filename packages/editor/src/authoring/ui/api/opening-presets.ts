'use client';
import { savedAuthoringDraftSchemaV1 } from '@daoyuan/editor/domain/contracts';
import {
  workshopAuthoringOpeningPresetsReadModelSchemaV1,
  type WorkshopAuthoringOpeningPresetsReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import type { z } from 'zod';

import { authoring, draftPath, jsonRequest, requestData } from './request';

/** The editable part of an opening presets read. */
export const openingPresetsValueSchema = workshopAuthoringOpeningPresetsReadModelSchemaV1.pick({
  openingPresets: true, openingPresetOrder: true,
});
export type OpeningPresetsValue = z.infer<typeof openingPresetsValueSchema>;

/** The editable value of an opening presets read, without its Draft address. */
export function openingPresetsSectionValue(
  { openingPresets, openingPresetOrder }: WorkshopAuthoringOpeningPresetsReadModelV1,
): OpeningPresetsValue {
  return { openingPresets, openingPresetOrder };
}

export function getOpeningPresets(draftId: string): Promise<WorkshopAuthoringOpeningPresetsReadModelV1> {
  return requestData(draftPath(draftId, '/opening-presets'), workshopAuthoringOpeningPresetsReadModelSchemaV1, authoring('get_opening_presets'));
}

export function saveOpeningPresets(draftId: string, expectedRevision: number, value: OpeningPresetsValue) {
  return requestData(
    draftPath(draftId, '/opening-presets'),
    savedAuthoringDraftSchemaV1,
    authoring('updateOpeningPresets'),
    jsonRequest('PUT', { schemaVersion: 2, data: { expectedRevision, ...value } }),
  );
}
