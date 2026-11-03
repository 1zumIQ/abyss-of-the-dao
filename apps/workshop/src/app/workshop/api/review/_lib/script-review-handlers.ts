import 'server-only';

import { getReviewSubmissionCommandSchemaV1 } from '@daoyuan/review/domain';
import { scriptReviewAnalysisViewCodec } from '@daoyuan/script-review/domain/analysis-view';
import {
  scriptReviewRetryCommandSchemaV1,
  scriptReviewRetryResponseSchemaV1,
} from '@daoyuan/script-review/domain/transport';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import { requirePrimaryAdministrationSession } from '@daoyuan/workshop-governance/administration/server/access-policy';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import { evaluateWorkshopScriptReviewAvailability } from '#workshop/provider/production-access';
import { workshopReviewReadOperations } from '@/platform/review/read-runtime';
import {
  presentWorkshopScriptReviewAnalysis,
  readWorkshopScriptReviewAnalysisFacts,
} from '@/platform/script-review/analysis-read';
import { retryWorkshopScriptReview } from '@/platform/script-review/retry';

import { workshopReviewHttpError } from './http';
import { readAsActor, readRoute, respond } from './read-route';
import {
  projectWorkshopScriptReviewHttpError,
  workshopScriptReviewHttpError,
} from './script-review-http';

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const submissionParametersSchema = getReviewSubmissionCommandSchemaV1.shape.data;
const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

/**
 * The advisory analysis view Review shows beside a submission. Review decides
 * who may see the submission; Script Review reads its attempts in the same
 * read transaction and its private report after it. While Script Review is
 * unavailable the route does not exist.
 */
export async function workshopScriptReviewAnalysisHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const parameters = await readRoute(params, submissionParametersSchema);
  if (parameters instanceof Response) return parameters;
  if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
  if (!await evaluateWorkshopScriptReviewAvailability()) return workshopReviewHttpError('NOT_FOUND');
  return respond(request, 'get_script_review_analysis', async () => {
    const facts = await readAsActor(request, async (actor, transaction) => (
      readWorkshopScriptReviewAnalysisFacts(
        actor,
        transaction,
        await workshopReviewReadOperations.authorizeSubmissionAccess(
          actor,
          transaction,
          parameters.submissionId,
        ),
      )
    ));
    return workshopBrowserJsonResponse(
      scriptReviewAnalysisViewCodec.currentSchema,
      scriptReviewAnalysisViewCodec.encode(await presentWorkshopScriptReviewAnalysis(facts)),
      { headers: WORKSHOP_API_NO_STORE_HEADERS },
    );
  }, 'script_review');
}

/** An administrator's retry, optionally skipping tool stages, of a failed analysis. */
export async function workshopScriptReviewRetryHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  if (
    process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'
    || !await evaluateWorkshopScriptReviewAvailability()
  ) {
    return workshopScriptReviewHttpError('NOT_FOUND');
  }
  const rejected = rejectWorkshopBrowserMutation(
    request, process.env, 'script_review', 'retry_script_review', workshopScriptReviewHttpError,
  );
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, submissionParametersSchema);
  if (!parameters) return workshopScriptReviewHttpError('NOT_FOUND');
  if (request.method !== 'POST' || !hasNoQueryParameters(request)) {
    return workshopScriptReviewHttpError('INVALID_REQUEST');
  }
  try {
    // Retrying is administration, which never accepts the embed-session fallback.
    await requirePrimaryAdministrationSession(request, process.env);
    const body = await parseWorkshopJson(request, scriptReviewRetryCommandSchemaV1);
    if (!body.ok) return workshopScriptReviewHttpError(body.code, body.status);
    const result = await retryWorkshopScriptReview(
      requestIdentity,
      request,
      { submissionId: parameters.submissionId, ...body.value.data },
      process.env,
    );
    try {
      return workshopBrowserJsonResponse(scriptReviewRetryResponseSchemaV1, {
        schemaVersion: 1,
        data: result,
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
      'script_review',
      'retry_script_review',
      projectWorkshopScriptReviewHttpError,
      request,
    );
  }
}
