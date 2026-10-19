import 'server-only';

import {
  evaluateWorkshopBrowserMutation,
  reportWorkshopBrowserMutationConfigurationFailure,
} from '@/app/workshop/api/_lib/browser-mutation';
import { workshopDraftIdSchema } from '@/modules/authoring/domain';
import {
  submitDraftCommandSchemaV1,
  validateDraftCommandSchemaV1,
  workshopAuthorValidationRunTransportResponseSchemaV1,
  type SubmitDraftOutcomeV1,
  type SubmitDraftCommandV1,
  type ValidateDraftCommandV1,
  type ValidationRunReadModelV1,
} from '@/modules/validation/domain';
import {
  projectWorkshopAuthorValidationRunTransport,
} from '@/modules/validation/server/author-transport';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { parseWorkshopJson } from '@/app/workshop/api/_lib/http';
import { z } from 'zod';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import {
  createWorkshopValidationRuntime,
} from '@/modules/validation/server/runtime';
import {
  getWorkshopWorkflowDispatchService,
} from '@/platform/workflow-dispatch/runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import type {
  WorkshopValidationRequestService,
} from '@/modules/validation/server/request-service';

import {
  WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
  WORKSHOP_VALIDATION_NO_STORE_HEADERS,
  hasNoQueryParameters,
  projectWorkshopValidationHttpError,
  workshopSubmitDraftHttpResponse,
  workshopValidationHttpError,
} from './http';

const draftParametersSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
});

const draftMutationBodySchemaV1 = createEnvelopeSchema(
  WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
  z.object({
    expectedRevision: z.number().int().nonnegative().safe(),
  }),
);

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopValidationHttpRequestService = Readonly<{
  validateDraft: (
    request: Request,
    command: ValidateDraftCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ValidationRunReadModelV1>;
  submitDraft: (
    request: Request,
    command: SubmitDraftCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<SubmitDraftOutcomeV1>;
}>;

export type WorkshopValidationHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopValidationHttpRequestService;
  environment: WorkshopEnvironment;
}>;

function isWorkshopEnabled(environment: WorkshopEnvironment): boolean {
  return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
}

async function readParameters<Parameters>(
  params: Promise<DynamicParameters>,
  schema: z.ZodType<Parameters>,
): Promise<Parameters | null> {
  try {
    const parsed = schema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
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
    const result = evaluateWorkshopBrowserMutation(
      request,
      dependencies.environment,
    );
    if (result.ok) return null;
    const response = workshopValidationHttpError(
      result.reason === 'CONFIGURATION_INVALID'
        ? 'SERVICE_UNAVAILABLE'
        : 'FORBIDDEN',
    );
    return result.reason === 'CONFIGURATION_INVALID'
      ? reportWorkshopBrowserMutationConfigurationFailure(
          request, response, 'validation', operation,
        )
      : response;
  }

  async function validateDraft(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request, 'validate_draft');
    if (denied) return denied;

    const parameters = await readParameters(params, draftParametersSchema);
    if (!parameters) return workshopValidationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopValidationHttpError('INVALID_REQUEST');
    }

    const body = await parseWorkshopJson(
      request,
      draftMutationBodySchemaV1,
    );
    if (!body.ok) return workshopValidationHttpError(body.code, body.status);

    try {
      const command = runFailurePhaseSync('request_decode', () => validateDraftCommandSchemaV1.parse({
        schemaVersion: body.value.schemaVersion,
        data: { draftId: parameters.draftId, ...body.value.data },
      }));
      const service = runFailurePhaseSync('runtime_initialization', () => (
        dependencies.getRequestService()
      ));
      const run = await service.validateDraft(
        request,
        command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopAuthorValidationRunTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
        data: runFailurePhaseSync('response_projection', () => (
          projectWorkshopAuthorValidationRunTransport(run)
        )),
      }, {
        status: run.status === 'queued' || run.status === 'running' ? 202 : 200,
        headers: {
          ...WORKSHOP_VALIDATION_NO_STORE_HEADERS,
          ...(run.status === 'queued' || run.status === 'running'
            ? {
                Location:
                  `/workshop/api/validation-runs/${run.validationRunId}`,
              }
            : {}),
        },
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'validation',
        'validate_draft',
        projectWorkshopValidationHttpError,
        request,
      );
    }
  }

  async function submitDraft(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request, 'submit_draft');
    if (denied) return denied;

    const parameters = await readParameters(params, draftParametersSchema);
    if (!parameters) return workshopValidationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopValidationHttpError('INVALID_REQUEST');
    }

    const body = await parseWorkshopJson(
      request,
      draftMutationBodySchemaV1,
    );
    if (!body.ok) return workshopValidationHttpError(body.code, body.status);

    try {
      const command = runFailurePhaseSync('request_decode', () => submitDraftCommandSchemaV1.parse({
        schemaVersion: body.value.schemaVersion,
        data: { draftId: parameters.draftId, ...body.value.data },
      }));
      const service = runFailurePhaseSync('runtime_initialization', () => (
        dependencies.getRequestService()
      ));
      const outcome = await service.submitDraft(
        request,
        command,
        dependencies.environment,
      );
      return runFailurePhaseSync('response_projection', () => (
        workshopSubmitDraftHttpResponse(outcome)
      ));
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'validation',
        'submit_draft',
        projectWorkshopValidationHttpError,
        request,
      );
    }
  }

  return Object.freeze({
    validateDraft,
    submitDraft,
  });
}

let requestService: WorkshopValidationRequestService | undefined;

function getWorkshopValidationRequestService(): WorkshopValidationRequestService {
  const dispatch = getWorkshopWorkflowDispatchService();
  requestService ??= createWorkshopValidationRuntime(
    createWorkshopRegistryBackedRequestIdentity(),
    process.env,
    Object.freeze({
      async enqueueValidationRun(validationRunId: string) {
        await dispatch.dispatch({ kind: 'validation', validationRunId });
        return Object.freeze({});
      },
    }),
  );
  return requestService;
}

export const workshopValidationExecutionHttpHandlers =
  createWorkshopValidationHttpHandlers({
    getRequestService: getWorkshopValidationRequestService,
    environment: process.env,
  });
