'use client';
import {
  savedAuthoringDraftSchemaV1,
} from '@daoyuan/editor/domain/contracts';
import {
  workshopAuthoringEditorRelationsSchemaV1,
  type WorkshopAuthoringEditorRelationsV1,
  workshopDraftResolutionPreviewSchemaV1,
  type WorkshopDraftResolutionPreviewV1,
} from '@daoyuan/editor/authoring/domain';
import {
  registryTargetsApiPath,
} from '@daoyuan/registry/domain/routes';
import {
  registryTargetsResponseEnvelopeSchemaV1,
  type RegistryTargetV1,
} from '@daoyuan/registry/domain/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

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

export function searchRegistryTargets(
  query: string,
): Promise<readonly RegistryTargetV1[]> {
  return runPromise(Effect.gen(function* () {
    const search = new URLSearchParams({ query: query.normalize('NFC').trim() });
    const response = yield* awaitPort(requestEnvelope(
      `${registryTargetsApiPath()}?${search.toString()}`,
      registryTargetsResponseEnvelopeSchemaV1,
      { cache: 'default', credentials: 'omit' },
    ));
    return response.data.targets;
  }));
}
