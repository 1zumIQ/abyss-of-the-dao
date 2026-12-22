import 'server-only';

import { reviewSubmissionParametersSchema } from '@daoyuan/review/domain';
import { scriptReviewAnalysisViewCodec } from '@daoyuan/script-review/domain/analysis-view';
import {
  scriptReviewRetryCommandSchemaV1,
  scriptReviewRetryResponseSchemaV1,
} from '@daoyuan/script-review/domain/transport';
import {
  workshopBrowserJsonResponse,
  workshopValidatedBrowserJsonResponse,
} from '@daoyuan/workshop-client/server/browser-json';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import { requirePrimaryAdministrationSession } from '@daoyuan/workshop-administration/server/access-policy';
import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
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
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { hasNoQueryParameters } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

/**
 * The advisory analysis view Review shows beside a submission. Review decides
 * who may see the submission; Script Review reads its attempts in the same
 * read transaction and its private report after it. While Script Review is
 * unavailable the route does not exist.
 */
export function workshopScriptReviewAnalysisHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const parameters = yield* portStep(() => readRoute(params, reviewSubmissionParametersSchema));
    if (parameters instanceof Response) return parameters;
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
    if (!(yield* portStep(() => evaluateWorkshopScriptReviewAvailability()))) return workshopReviewHttpError('NOT_FOUND');
    return yield* portStep(() => respond(request, 'get_script_review_analysis', () => runPromise(Effect.gen(function* () {
      const facts = yield* portStep(() => readAsActor(request, (actor, transaction) => runPromise(Effect.gen(function* () {
        const submission = yield* portStep(() => workshopReviewReadOperations.authorizeSubmissionAccess(
          actor,
          transaction,
          parameters.submissionId,
        ));
        return yield* portStep(() => readWorkshopScriptReviewAnalysisFacts(actor, transaction, submission));
      }))));
      return workshopValidatedBrowserJsonResponse(
        scriptReviewAnalysisViewCodec.encode((yield* portStep(() => presentWorkshopScriptReviewAnalysis(facts)))),
        { headers: WORKSHOP_API_NO_STORE_HEADERS },
      );
    })), 'script_review'));
  }));
}

/** An administrator's retry, optionally skipping tool stages, of a failed analysis. */
export function workshopScriptReviewRetryHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    if (
      !isWorkshopZoneEnabled(process.env)
      || !(yield* portStep(() => evaluateWorkshopScriptReviewAvailability()))
    ) {
      return workshopScriptReviewHttpError('NOT_FOUND');
    }
    const rejected = rejectWorkshopBrowserMutation(
      request, process.env, 'script_review', 'retry_script_review', workshopScriptReviewHttpError,
    );
    if (rejected) return rejected;
    const parameters = yield* readWorkshopRouteParameters(params, reviewSubmissionParametersSchema);
    if (!parameters) return workshopScriptReviewHttpError('NOT_FOUND');
    if (request.method !== 'POST' || !hasNoQueryParameters(request)) {
      return workshopScriptReviewHttpError('INVALID_REQUEST');
    }
    return yield* portStep(() => respondWorkshopRoute('script_review', Effect.gen(function* () {
      // Retrying is administration, which never accepts the embed-session fallback.
      yield* portStep(() => requirePrimaryAdministrationSession(request, process.env));
      const body = yield* parseWorkshopJson(request, scriptReviewRetryCommandSchemaV1);
      if (!body.ok) return workshopScriptReviewHttpError(body.code);
      const result = yield* portStep(() => retryWorkshopScriptReview(
        requestIdentity,
        request,
        { submissionId: parameters.submissionId, ...body.value.data },
        process.env,
      ));
      return yield* Effect.try({
        try: () => workshopBrowserJsonResponse(scriptReviewRetryResponseSchemaV1, {
          schemaVersion: 1,
          data: result,
        }, {
          status: result.changed ? 201 : 200,
          headers: WORKSHOP_API_NO_STORE_HEADERS,
        }),
        catch: (error) => new WorkshopMutationOutcomeUnknownError(error),
      });
    }), {
      request,
      subsystem: 'script_review',
      operation: 'retry_script_review',
      project: projectWorkshopScriptReviewHttpError,
    }));
  }));
}
