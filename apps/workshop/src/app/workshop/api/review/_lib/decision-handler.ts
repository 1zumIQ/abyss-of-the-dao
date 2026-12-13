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
} from '@daoyuan/review/domain';
import {
  submitWorkshopReviewDecision,
} from '@/platform/review/decision-runtime';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';

import {
  projectWorkshopReviewHttpError,
  workshopReviewHttpError,
} from './http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const submissionParametersSchema = getReviewSubmissionCommandSchemaV1.shape.data;
const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export function workshopReviewDecisionHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopReviewHttpError('NOT_FOUND');
    }
    const rejected = rejectWorkshopBrowserMutation(
      request, process.env, 'review', 'decide_submission', workshopReviewHttpError,
    );
    if (rejected) return rejected;
    const parameters = yield* readWorkshopRouteParameters(params, submissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
    const body = yield* parseWorkshopJson(request, reviewDecisionTransportCommandSchemaV1);
    if (!body.ok) return workshopReviewHttpError(body.code, body.status);
    const command = reviewDecisionRequestCommandSchemaV1.parse({
      submissionId: parameters.submissionId,
      ...body.value.data,
    });

    return yield* portStep(() => respondWorkshopRoute('review', Effect.gen(function* () {
      const result = yield* portStep(() => submitWorkshopReviewDecision(
        requestIdentity,
        request,
        command,
        process.env,
      ));
      return yield* Effect.try({
        try: () => workshopBrowserJsonResponse(reviewDecisionTransportResponseSchemaV2, {
          schemaVersion: 2,
          data: result.value,
        }, {
          status: result.changed ? 201 : 200,
          headers: WORKSHOP_API_NO_STORE_HEADERS,
        }),
        catch: (error) => new WorkshopMutationOutcomeUnknownError(error),
      });
    }), {
      request,
      subsystem: 'review',
      operation: 'decide_submission',
      project: projectWorkshopReviewHttpError,
    }));
  }));
}
