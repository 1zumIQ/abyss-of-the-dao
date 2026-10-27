'use client';
import {
  workshopAuthoringDraftDiffTransportCodec,
  type WorkshopAuthoringDraftDiffTransportV2,
} from '@daoyuan/editor/authoring/domain/draft-diff';
import {
  workshopAuthorSubmitDraftTransportResponseSchemaV1,
  workshopAuthorValidationRunTransportResponseSchemaV1,
  type WorkshopAuthorSubmitDraftOutcomeTransportV1,
  type WorkshopAuthorValidationRunTransportV1,
} from '@daoyuan/validation/domain';

import {
  draftPath,
  encoded,
  jsonRequest,
  requestEnvelope,
  requestVersionedData,
} from './request';

export function getDraftDiff(
  draftId: string,
): Promise<WorkshopAuthoringDraftDiffTransportV2> {
  return requestVersionedData(
    draftPath(draftId, '/diff'),
    workshopAuthoringDraftDiffTransportCodec.decodedSchema.transform(({ data }) => data),
  );
}

export async function startValidation(
  draftId: string,
  expectedRevision: number,
): Promise<WorkshopAuthorValidationRunTransportV1> {
  const response = await requestEnvelope(
    draftPath(draftId, '/validation-runs'),
    workshopAuthorValidationRunTransportResponseSchemaV1,
    jsonRequest('POST', {
      schemaVersion: 1,
      data: { draftId, expectedRevision },
    }),
  );
  return response.data;
}

export async function getValidationRun(
  validationRunId: string,
): Promise<WorkshopAuthorValidationRunTransportV1> {
  const response = await requestEnvelope(
    `/workshop/api/validation-runs/${encoded(validationRunId)}`,
    workshopAuthorValidationRunTransportResponseSchemaV1,
  );
  return response.data;
}

export async function submitDraft(
  draftId: string,
  expectedRevision: number,
): Promise<WorkshopAuthorSubmitDraftOutcomeTransportV1> {
  const response = await requestEnvelope(
    draftPath(draftId, '/submissions'),
    workshopAuthorSubmitDraftTransportResponseSchemaV1,
    jsonRequest('POST', {
      schemaVersion: 1,
      data: { draftId, expectedRevision },
    }),
    [422, 503],
  );
  return response.data;
}
