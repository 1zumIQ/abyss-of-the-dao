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
import type { AuthoringDraftRelationsValue } from '@daoyuan/domain/mod-content/draft';
import {
  registryTargetsApiPath,
} from '@daoyuan/registry/domain/routes';
import {
  registryTargetsResponseEnvelopeSchema,
  type RegistryTarget,
} from '@daoyuan/registry/domain/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { DraftSectionSaveResult } from '../state/draft-mutation-coordinator';
import {
  authoring,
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
    authoring('get_editor_relations'),
  );
}

/** The editable value of a relations read, without its Draft address. */
export function relationsSectionValue(
  { dependencies, conflicts }: WorkshopAuthoringEditorRelationsV1,
): AuthoringDraftRelationsValue {
  return { dependencies, conflicts };
}

export function getDraftResolutionPreview(
  draftId: string,
): Promise<WorkshopDraftResolutionPreviewV1> {
  return requestData(
    draftPath(draftId, '/resolution-preview'),
    workshopDraftResolutionPreviewSchemaV1,
    authoring('get_resolution_preview'),
  );
}

export function saveRelationsSection(
  draftId: string,
  expectedRevision: number,
  value: AuthoringDraftRelationsValue,
): Promise<DraftSectionSaveResult> {
  return requestData(
    draftPath(draftId, '/relations'),
    savedAuthoringDraftSchemaV1,
    authoring('updateRelations'),
    jsonRequest('PUT', {
      schemaVersion: 1,
      data: { expectedRevision, ...value },
    }),
  );
}

/**
 * A target a new relation can name: the fixed `daoyuan.core` root that the
 * exact registered card supplies, or a published package. Card components are
 * no targets; the Registry search offers neither.
 */
export type AuthoringRelationTarget = RegistryTarget;

/** Searches for a query that `registryTargetSearchQuerySchemaV1` has already normalized. */
export function searchRegistryTargets(
  query: string,
): Promise<readonly AuthoringRelationTarget[]> {
  return runPromise(Effect.gen(function* () {
    const search = new URLSearchParams({ query });
    const response = yield* awaitPort(requestEnvelope(
      `${registryTargetsApiPath()}?${search.toString()}`,
      registryTargetsResponseEnvelopeSchema,
      { subsystem: 'registry', operation: 'list_targets' },
      { cache: 'default', credentials: 'omit' },
    ));
    return response.data.targets;
  }));
}
