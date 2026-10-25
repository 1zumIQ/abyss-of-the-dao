import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import {
  reviewDecisionRequestCommandSchemaV1,
  reviewDecisionTransportCommandSchemaV1,
  reviewDecisionTransportResponseSchemaV2,
  getReviewSubmissionCommandSchemaV1,
} from '@/modules/review/domain';
import {
  submitWorkshopReviewDecision,
} from '@/modules/review/server/decision-operation';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  projectWorkshopReviewHttpError,
  workshopReviewHttpError,
} from './http';

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const submissionParametersSchema = getReviewSubmissionCommandSchemaV1.shape.data;
const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export async function workshopReviewDecisionHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopReviewHttpError('NOT_FOUND');
  }
  const rejected = rejectWorkshopBrowserMutation(
    request, process.env, 'review', 'decide_submission', workshopReviewHttpError,
  );
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, submissionParametersSchema);
  if (!parameters) return workshopReviewHttpError('NOT_FOUND');
  if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
  const body = await parseWorkshopJson(request, reviewDecisionTransportCommandSchemaV1);
  if (!body.ok) return workshopReviewHttpError(body.code, body.status);
  const command = reviewDecisionRequestCommandSchemaV1.parse({
    submissionId: parameters.submissionId,
    ...body.value.data,
  });

  try {
    const result = await submitWorkshopReviewDecision(
      requestIdentity,
      request,
      command,
      process.env,
    );
    try {
      return workshopBrowserJsonResponse(reviewDecisionTransportResponseSchemaV2, {
        schemaVersion: 2,
        data: result.value,
      }, {
        status: result.changed ? 201 : 200,
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      throw new WorkshopMutationOutcomeUnknownError(error);
    }
  } catch (error) {
    return mapAndReportWorkshopHttpFailure(
      error,
      'review',
      'decide_submission',
      projectWorkshopReviewHttpError,
      request,
    );
  }
}
