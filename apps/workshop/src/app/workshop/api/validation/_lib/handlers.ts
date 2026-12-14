import 'server-only';

import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { workshopDraftLocatorSchema } from '@daoyuan/editor/domain/contracts';
import {
  submitDraftCommandSchemaV1,
  validateDraftCommandSchemaV1,
  workshopAuthorValidationRunTransportResponseSchemaV1,
} from '@daoyuan/validation/domain';
import {
  projectWorkshopAuthorValidationRunTransport,
} from '@daoyuan/validation/server/author-transport';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import { z } from 'zod';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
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
  hasNoQueryParameters,
  projectWorkshopValidationHttpError,
  workshopSubmitDraftHttpResponse,
  workshopValidationHttpError,
} from './http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

const draftMutationBodySchemaV1 = createEnvelopeSchema(
  WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
  z.object({
    expectedRevision: z.number().int().nonnegative().safe(),
  }),
);

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopValidationHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopValidationRequestService;
  environment: WorkshopEnvironment;
}>;

function isWorkshopEnabled(environment: WorkshopEnvironment): boolean {
  return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
}

export function createWorkshopValidationHttpHandlers(
  dependencies: WorkshopValidationHandlerDependencies,
) {
  function disabled(): Response | null {
    return isWorkshopEnabled(dependencies.environment)
      ? null
      : workshopValidationHttpError('NOT_FOUND');
  }

  function assertMutationBoundary(
    request: Request,
    operation: 'validate_draft' | 'submit_draft',
  ): Response | null {
    return rejectWorkshopBrowserMutation(
      request, dependencies.environment, 'validation', operation, workshopValidationHttpError,
    );
  }

  function validateDraft(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const denied = assertMutationBoundary(request, 'validate_draft');
      if (denied) return denied;

      const parameters = yield* readWorkshopRouteParameters(params, workshopDraftLocatorSchema);
      if (!parameters) return workshopValidationHttpError('NOT_FOUND');
      if (!hasNoQueryParameters(request)) {
        return workshopValidationHttpError('INVALID_REQUEST');
      }

      const body = yield* parseWorkshopJson(
        request,
        draftMutationBodySchemaV1,
      );
      if (!body.ok) return workshopValidationHttpError(body.code, body.status);

      return yield* portStep(() => respondWorkshopRoute('validation', Effect.gen(function* () {
        const command = runFailurePhaseSync('request_decode', () => validateDraftCommandSchemaV1.parse({
          schemaVersion: body.value.schemaVersion,
          data: { draftId: parameters.draftId, ...body.value.data },
        }));
        const service = runFailurePhaseSync('runtime_initialization', () => (
          dependencies.getRequestService()
        ));
        const run = yield* portStep(() => service.validateDraft(
          request,
          command,
          dependencies.environment,
        ));
        return workshopBrowserJsonResponse(workshopAuthorValidationRunTransportResponseSchemaV1, {
          schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
          data: runFailurePhaseSync('response_projection', () => (
            projectWorkshopAuthorValidationRunTransport(run)
          )),
        }, {
          status: run.status === 'queued' || run.status === 'running' ? 202 : 200,
          headers: {
            ...WORKSHOP_API_NO_STORE_HEADERS,
            ...(run.status === 'queued' || run.status === 'running'
              ? {
                  Location:
                    `/workshop/api/validation-runs/${run.validationRunId}`,
                }
              : {}),
          },
        });
      }), {
        request,
        subsystem: 'validation',
        operation: 'validate_draft',
        project: projectWorkshopValidationHttpError,
      }));
    }));
  }

  function submitDraft(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const denied = assertMutationBoundary(request, 'submit_draft');
      if (denied) return denied;

      const parameters = yield* readWorkshopRouteParameters(params, workshopDraftLocatorSchema);
      if (!parameters) return workshopValidationHttpError('NOT_FOUND');
      if (!hasNoQueryParameters(request)) {
        return workshopValidationHttpError('INVALID_REQUEST');
      }

      const body = yield* parseWorkshopJson(
        request,
        draftMutationBodySchemaV1,
      );
      if (!body.ok) return workshopValidationHttpError(body.code, body.status);

      return yield* portStep(() => respondWorkshopRoute('validation', Effect.gen(function* () {
        const command = runFailurePhaseSync('request_decode', () => submitDraftCommandSchemaV1.parse({
          schemaVersion: body.value.schemaVersion,
          data: { draftId: parameters.draftId, ...body.value.data },
        }));
        const service = runFailurePhaseSync('runtime_initialization', () => (
          dependencies.getRequestService()
        ));
        const outcome = yield* portStep(() => service.submitDraft(
          request,
          command,
          dependencies.environment,
        ));
        return runFailurePhaseSync('response_projection', () => (
          workshopSubmitDraftHttpResponse(outcome)
        ));
      }), {
        request,
        subsystem: 'validation',
        operation: 'submit_draft',
        project: projectWorkshopValidationHttpError,
      }));
    }));
  }

  return Object.freeze({
    validateDraft,
    submitDraft,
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
