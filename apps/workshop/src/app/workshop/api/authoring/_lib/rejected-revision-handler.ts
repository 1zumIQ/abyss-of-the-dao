import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import {
  createAuthorRejectedRevision,
} from '@daoyuan/editor/authoring/server/rejected-revision';
import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import {
  WorkshopReviewProtocolSchemaVersion,
  authorRejectedRevisionTransportResponseSchemaV1,
  createAuthorRejectedRevisionCommandSchemaV1,
  reviewSubmissionParametersSchema,
} from '@daoyuan/review/domain';
import { runCommittedWorkshopMutation } from '@daoyuan/workshop-governance/identity/server/request-actor';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';

import { projectWorkshopAuthoringHttpError } from './http';
import {
  projectWorkshopReviewHttpError,
  workshopReviewHttpError,
} from '../../review/_lib/http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { hasNoQueryParameters } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export function createAuthorRejectedRevisionHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    if (!isWorkshopZoneEnabled(process.env)) {
      return workshopReviewHttpError('NOT_FOUND');
    }
    const rejected = rejectWorkshopBrowserMutation(
      request, process.env, 'review', 'create_rejected_revision', workshopReviewHttpError,
    );
    if (rejected) return rejected;
    const parameters = yield* readWorkshopRouteParameters(params, reviewSubmissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
    const body = yield* parseWorkshopJson(
      request,
      createAuthorRejectedRevisionCommandSchemaV1,
    );
    if (!body.ok) return workshopReviewHttpError(body.code);
    const command = { ...body.value.data, submissionId: parameters.submissionId };

    return yield* portStep(() => respondWorkshopRoute('review', Effect.gen(function* () {
      const mutation = yield* portStep(() => runCommittedWorkshopMutation(
        requestIdentity,
        request,
        (actor, transaction) => createAuthorRejectedRevision(actor, transaction, command),
        process.env,
      ));
      return workshopBrowserJsonResponse(authorRejectedRevisionTransportResponseSchemaV1, {
        schemaVersion: WorkshopReviewProtocolSchemaVersion,
        data: mutation.value,
      }, {
        status: mutation.changed ? 201 : 200,
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    }), {
      request,
      subsystem: 'review',
      operation: 'create_rejected_revision',
      // The Draft quota is Authoring's refusal, so it keeps its status and code.
      project: (error) => (error instanceof WorkshopAuthoringError
        ? projectWorkshopAuthoringHttpError(error)
        : projectWorkshopReviewHttpError(error)),
    }));
  }));
}
