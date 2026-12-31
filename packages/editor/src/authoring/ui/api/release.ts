'use client';
import {
  workshopAuthoringDraftDiffTransportCodec,
  type WorkshopAuthoringDraftDiffTransport,
} from '@daoyuan/editor/authoring/domain';
import {
  workshopAuthorSubmitDraftTransportResponseSchemaV1,
  workshopAuthorValidationRunTransportResponseSchemaV1,
  type WorkshopAuthorSubmitDraftOutcomeTransportV1,
  type WorkshopAuthorValidationRunTransportV1,
} from '@daoyuan/validation/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  authoring,
  draftPath,
  encoded,
  jsonRequest,
  requestEnvelope,
} from './request';

export function getDraftDiff(
  draftId: string,
): Promise<WorkshopAuthoringDraftDiffTransport> {
  return requestEnvelope(
    draftPath(draftId, '/diff'),
    workshopAuthoringDraftDiffTransportCodec.decodedSchema.transform(({ data }) => data),
    authoring('get_draft_diff'),
  );
}

export function startValidation(
  draftId: string,
  expectedRevision: number,
): Promise<WorkshopAuthorValidationRunTransportV1> {
  return runPromise(Effect.gen(function* () {
    const response = yield* awaitPort(requestEnvelope(
      draftPath(draftId, '/validation-runs'),
      workshopAuthorValidationRunTransportResponseSchemaV1,
      { subsystem: 'validation', operation: 'validate_draft' },
      jsonRequest('POST', {
        schemaVersion: 1,
        data: { draftId, expectedRevision },
      }),
    ));
    return response.data;
  }));
}

export function getValidationRun(
  validationRunId: string,
): Promise<WorkshopAuthorValidationRunTransportV1> {
  return runPromise(Effect.gen(function* () {
    const response = yield* awaitPort(requestEnvelope(
      `/workshop/api/validation-runs/${encoded(validationRunId)}`,
      workshopAuthorValidationRunTransportResponseSchemaV1,
      { subsystem: 'validation', operation: 'get_validation_run' },
    ));
    return response.data;
  }));
}

export function submitDraft(
  draftId: string,
  expectedRevision: number,
): Promise<WorkshopAuthorSubmitDraftOutcomeTransportV1> {
  return runPromise(Effect.gen(function* () {
    const response = yield* awaitPort(requestEnvelope(
      draftPath(draftId, '/submissions'),
      workshopAuthorSubmitDraftTransportResponseSchemaV1,
      { subsystem: 'validation', operation: 'submit_draft' },
      jsonRequest('POST', {
        schemaVersion: 1,
        data: { draftId, expectedRevision },
      }),
      [422, 503],
    ));
    return response.data;
  }));
}
