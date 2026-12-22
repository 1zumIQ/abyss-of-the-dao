import 'server-only';

import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { workshopDraftLocatorSchema } from '@daoyuan/editor/domain/contracts';
import {
  validateDraftCommandSchemaV1,
} from '@daoyuan/validation/domain';
import {
  projectWorkshopAuthorValidationRunTransport,
} from '@daoyuan/validation/server/author-transport';
import { workshopValidatedBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import {
  createWorkshopValidationRuntime,
} from '@/platform/validation/request-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import type {
  WorkshopValidationRequestService,
} from '@daoyuan/validation/server/request-service';

import {
  WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
  projectWorkshopValidationHttpError,
  workshopSubmitDraftHttpResponse,
  workshopValidationHttpError,
} from './http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { hasNoQueryParameters } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

// The route is the sole source of the draft ID for validation and submission.
const draftMutationBodySchemaV1 = validateDraftCommandSchemaV1.extend({
  data: validateDraftCommandSchemaV1.shape.data.pick({ expectedRevision: true }),
});

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopValidationHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopValidationRequestService;
  environment: WorkshopEnvironment;
}>;

export function createWorkshopValidationHttpHandlers(
  dependencies: WorkshopValidationHandlerDependencies,
) {
  function mutate(request: Request, params: Promise<DynamicParameters>, operation: 'validate_draft' | 'submit_draft') {
    return runPromise(Effect.gen(function* () {
      const { environment } = dependencies;
      if (!isWorkshopZoneEnabled(environment)) return workshopValidationHttpError('NOT_FOUND');
      const denied = rejectWorkshopBrowserMutation(
        request, environment, 'validation', operation, workshopValidationHttpError,
      );
      if (denied) return denied;

      const parameters = yield* readWorkshopRouteParameters(params, workshopDraftLocatorSchema);
      if (!parameters) return workshopValidationHttpError('NOT_FOUND');
      if (!hasNoQueryParameters(request)) return workshopValidationHttpError('INVALID_REQUEST');
      const body = yield* parseWorkshopJson(request, draftMutationBodySchemaV1);
      if (!body.ok) return workshopValidationHttpError(body.code);

      return yield* portStep(() => respondWorkshopRoute('validation', Effect.gen(function* () {
        const command = { schemaVersion: body.value.schemaVersion, data: { ...body.value.data, draftId: parameters.draftId } };
        const service = runFailurePhaseSync('runtime_initialization', () => dependencies.getRequestService());
        if (operation === 'submit_draft') {
          const outcome = yield* portStep(() => service.submitDraft(request, command, environment));
          return runFailurePhaseSync('response_projection', () => workshopSubmitDraftHttpResponse(outcome));
        }
        const run = yield* portStep(() => service.validateDraft(request, command, environment));
        const pending = run.status === 'queued' || run.status === 'running';
        return workshopValidatedBrowserJsonResponse({
          schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
          data: runFailurePhaseSync('response_projection', () => projectWorkshopAuthorValidationRunTransport(run)),
        }, {
          status: pending ? 202 : 200,
          headers: {
            ...WORKSHOP_API_NO_STORE_HEADERS,
            ...(pending && { Location: `/workshop/api/validation-runs/${run.validationRunId}` }),
          },
        });
      }), { request, subsystem: 'validation', operation, project: projectWorkshopValidationHttpError }));
    }));
  }

  return Object.freeze({
    validateDraft: (request: Request, params: Promise<DynamicParameters>) => mutate(request, params, 'validate_draft'),
    submitDraft: (request: Request, params: Promise<DynamicParameters>) => mutate(request, params, 'submit_draft'),
  });
}

let requestService: WorkshopValidationRequestService | undefined;

function getWorkshopValidationRequestService(): WorkshopValidationRequestService {
  requestService ??= createWorkshopValidationRuntime(
    createWorkshopRegistryBackedRequestIdentity(),
    process.env,
  );
  return requestService;
}

export const workshopValidationExecutionHttpHandlers =
  createWorkshopValidationHttpHandlers({
    getRequestService: getWorkshopValidationRequestService,
    environment: process.env,
  });
