'use client';
import {
  savedAuthoringDraftSchemaV1,
} from '@daoyuan/editor/domain/contracts';
import {
  workshopAuthoringEditorRelationsSchemaV1,
  type WorkshopAuthoringEditorRelationsV1,
} from '@daoyuan/editor/authoring/domain/editor-read-model';
import {
  workshopDraftResolutionPreviewSchemaV1,
  type WorkshopDraftResolutionPreviewV1,
} from '@daoyuan/editor/authoring/domain/resolution-preview';
import {
  registryTargetsApiPath,
  registryTargetsResponseEnvelopeSchemaV1,
  type RegistryTargetV1,
} from '@daoyuan/registry/domain';

import type { DraftSectionSaveResult } from '../state/draft-mutation-coordinator';
import {
  draftPath,
  jsonRequest,
  requestData,
  requestEnvelope,
} from './request';

export function getRelationsSection(
  draftId: string,
): Promise<WorkshopAuthoringEditorRelationsV1> {
  return requestData(
    draftPath(draftId, '/relations'),
    workshopAuthoringEditorRelationsSchemaV1,
  );
}

export function getDraftResolutionPreview(
  draftId: string,
): Promise<WorkshopDraftResolutionPreviewV1> {
  return requestData(
    draftPath(draftId, '/resolution-preview'),
    workshopDraftResolutionPreviewSchemaV1,
  );
}

export function saveRelationsSection(
  draftId: string,
  expectedRevision: number,
  value: Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>,
): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(draftId, '/relations'),
    savedAuthoringDraftSchemaV1,
    jsonRequest('PUT', {
      schemaVersion: 1,
      data: { expectedRevision, ...value },
    }),
  );
}

export async function searchRegistryTargets(
  query: string,
): Promise<readonly RegistryTargetV1[]> {
  const search = new URLSearchParams({ query: query.normalize('NFC').trim() });
  const response = await requestEnvelope(
    `${registryTargetsApiPath()}?${search.toString()}`,
    registryTargetsResponseEnvelopeSchemaV1,
    { cache: 'default', credentials: 'omit' },
  );
  return response.data.targets;
}
