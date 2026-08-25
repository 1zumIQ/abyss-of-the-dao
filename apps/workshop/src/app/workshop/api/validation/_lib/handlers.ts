import 'server-only';

import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { workshopDraftIdSchema } from '@/modules/authoring/domain';
import {
  getValidationRunCommandSchemaV1,
  submitDraftCommandSchemaV1,
  validateDraftCommandSchemaV1,
  validationRunIdSchema,
  workshopAuthorValidationRunTransportResponseSchemaV1,
  type SubmitDraftOutcomeV1,
  type GetValidationRunCommandV1,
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

const validationRunParametersSchema = z.strictObject({
  runId: validationRunIdSchema,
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
  getValidationRun: (
    request: Request,
    command: GetValidationRunCommandV1,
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

  function assertMutationBoundary(request: Request): Response | null {
    const result = evaluateWorkshopBrowserMutation(
      request,
      dependencies.environment,
    );
    if (result.ok) return null;
    return workshopValidationHttpError(
      result.reason === 'CONFIGURATION_INVALID'
        ? 'SERVICE_UNAVAILABLE'
        : 'FORBIDDEN',
    );
  }

  async function validateDraft(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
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
      const command = validateDraftCommandSchemaV1.parse({
        schemaVersion: body.value.schemaVersion,
        data: { draftId: parameters.draftId, ...body.value.data },
      });
      const run = await dependencies.getRequestService().validateDraft(
        request,
        command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopAuthorValidationRunTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
        data: projectWorkshopAuthorValidationRunTransport(run),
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

  async function getValidationRun(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;

    const parameters = await readParameters(params, validationRunParametersSchema);
    if (!parameters) return workshopValidationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopValidationHttpError('INVALID_REQUEST');
    }

    try {
      const command = getValidationRunCommandSchemaV1.parse({
        schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
        data: { validationRunId: parameters.runId },
      });
      const run = await dependencies.getRequestService().getValidationRun(
        request,
        command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopAuthorValidationRunTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
        data: projectWorkshopAuthorValidationRunTransport(run),
      }, {
        headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'validation',
        'get_validation_run',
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
    const denied = assertMutationBoundary(request);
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
      const command = submitDraftCommandSchemaV1.parse({
        schemaVersion: body.value.schemaVersion,
        data: { draftId: parameters.draftId, ...body.value.data },
      });
      const outcome = await dependencies.getRequestService().submitDraft(
        request,
        command,
        dependencies.environment,
      );
      return workshopSubmitDraftHttpResponse(outcome);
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
    getValidationRun,
    submitDraft,
  });
}
