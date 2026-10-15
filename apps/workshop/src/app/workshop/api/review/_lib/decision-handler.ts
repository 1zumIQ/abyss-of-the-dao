import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import {
  evaluateWorkshopBrowserMutation,
  reportWorkshopBrowserMutationConfigurationFailure,
} from '@/app/workshop/api/_lib/browser-mutation';
import {
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import {
  reviewDecisionRequestCommandSchemaV1,
  reviewDecisionTransportCommandSchemaV1,
  reviewDecisionTransportResponseSchemaV2,
  getReviewSubmissionCommandSchemaV1,
} from '@/modules/review/domain';
import {
  decideWorkshopReviewSubmission,
} from '@/modules/review/server/decision-operation';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import { getWorkshopWorkflowDispatchService } from '@/platform/providers/workflow-dispatch-runtime';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { WorkshopMutationOutcomeUnknownError } from '@/platform/mutation-outcome';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  WORKSHOP_REVIEW_NO_STORE_HEADERS,
  projectWorkshopReviewHttpError,
  workshopReviewHttpError,
} from './http';

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const submissionParametersSchema = getReviewSubmissionCommandSchemaV1.shape.data;
const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

async function readSubmissionParameters(
  params: Promise<DynamicParameters>,
): Promise<{ submissionId: string } | null> {
  try {
    const parsed = submissionParametersSchema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function workshopReviewDecisionHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopReviewHttpError('NOT_FOUND');
  }
  const boundary = evaluateWorkshopBrowserMutation(request, process.env);
  if (!boundary.ok) {
    return boundary.reason === 'CONFIGURATION_INVALID'
      ? reportWorkshopBrowserMutationConfigurationFailure(
        request, workshopReviewHttpError('SERVICE_UNAVAILABLE'), 'review', 'decide_submission',
      )
      : workshopReviewHttpError('FORBIDDEN');
  }
  const parameters = await readSubmissionParameters(params);
  if (!parameters) return workshopReviewHttpError('NOT_FOUND');
  if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
  const body = await parseWorkshopJson(request, reviewDecisionTransportCommandSchemaV1);
  if (!body.ok) return workshopReviewHttpError(body.code, body.status);
  const command = reviewDecisionRequestCommandSchemaV1.parse({
    submissionId: parameters.submissionId,
    ...body.value.data,
  });

  let committed = false;
  try {
    const mutation = await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await decideWorkshopReviewSubmission(actor, transaction, command),
      ),
      process.env,
    );
    committed = true;
    const result = mutation.result;
    if (result.decision.outcome === 'approved') {
      await getWorkshopWorkflowDispatchService().dispatch({
        kind: 'publication',
        releasePublicationId:
          result.decision.releasePublication.releasePublicationId,
      });
    }
    return workshopBrowserJsonResponse(reviewDecisionTransportResponseSchemaV2, {
      schemaVersion: 2,
      data: result.value,
    }, {
      status: result.changed ? 201 : 200,
      headers: WORKSHOP_REVIEW_NO_STORE_HEADERS,
    });
  } catch (error) {
    return mapAndReportWorkshopHttpFailure(
      committed ? new WorkshopMutationOutcomeUnknownError(error) : error,
      'review',
      'decide_submission',
      projectWorkshopReviewHttpError,
      request,
    );
  }
}
