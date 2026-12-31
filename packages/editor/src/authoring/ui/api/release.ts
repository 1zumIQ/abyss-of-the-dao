'use client';
import {
  workshopAuthoringDraftDiffTransportCodec,
  workshopAuthoringEntryDetailsSchema,
  workshopDraftUpdatePreviewSchema,
  type WorkshopAuthoringDraftDiffTransport,
  type WorkshopAuthoringEntryDetails,
  type WorkshopDraftUpdatePreview,
  type WorkshopEntryDetailsRequest,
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
  requestData,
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

/** One page of the requested entries, or of every entry the Draft changed since its base release. */
export function getEntryDetails(
  draftId: string,
  { entryIds, fields, offset }: WorkshopEntryDetailsRequest,
): Promise<WorkshopAuthoringEntryDetails> {
  const query = new URLSearchParams({ offset: String(offset) });
  if (entryIds) query.set('entryIds', entryIds.join(','));
  if (fields.length > 0) query.set('fields', fields.join(','));
  return requestData(
    `${draftPath(draftId, '/entry-details')}?${query}`,
    workshopAuthoringEntryDetailsSchema,
    authoring('get_entry_details'),
  );
}

/** What the saved Draft does to new and to existing installs. */
export function getUpdatePreview(draftId: string): Promise<WorkshopDraftUpdatePreview> {
  return requestData(
    draftPath(draftId, '/update-preview'),
    workshopDraftUpdatePreviewSchema,
    authoring('get_update_preview'),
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
