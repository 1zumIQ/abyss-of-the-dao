import 'server-only';

import { workshopDraftIdSchema } from '@/modules/authoring/domain';
import {
  getValidationRunCommandSchemaV1,
  submitDraftCommandSchemaV1,
  validateDraftCommandSchemaV1,
  validationRunIdSchema,
  validationRunResponseSchemaV1,
  type SubmitDraftOutcomeV1,
  type ValidationRunReadModelV1,
} from '@/modules/validation/domain';
import { z } from 'zod';

import {
  WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
  WORKSHOP_VALIDATION_NO_STORE_HEADERS,
  hasNoQueryParameters,
  mapWorkshopValidationHttpError,
  parseWorkshopValidationJson,
  workshopSubmitDraftHttpResponse,
  workshopValidationHttpError,
} from './http';

const draftParametersSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
});

const validationRunParametersSchema = z.strictObject({
  runId: validationRunIdSchema,
});

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopValidationHttpRequestService = Readonly<{
  validateDraft: (
    request: Request,
    command: unknown,
    environment?: WorkshopEnvironment,
  ) => Promise<ValidationRunReadModelV1>;
  getValidationRun: (
    request: Request,
    command: unknown,
    environment?: WorkshopEnvironment,
  ) => Promise<ValidationRunReadModelV1>;
  submitDraft: (
    request: Request,
    command: unknown,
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

  async function validateDraft(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;

    const parameters = await readParameters(params, draftParametersSchema);
    if (!parameters) return workshopValidationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopValidationHttpError('INVALID_REQUEST');
    }

    const body = await parseWorkshopValidationJson(
      request,
      validateDraftCommandSchemaV1,
    );
    if (!body.ok) return workshopValidationHttpError(body.code, body.status);
    if (body.value.data.draftId !== parameters.draftId) {
      return workshopValidationHttpError('INVALID_REQUEST');
    }

    try {
      const run = await dependencies.getRequestService().validateDraft(
        request,
        body.value,
        dependencies.environment,
      );
      return Response.json(validationRunResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
        data: run,
      }), {
        headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopValidationHttpError(error);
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
      return Response.json(validationRunResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
        data: run,
      }), {
        headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopValidationHttpError(error);
    }
  }

  async function submitDraft(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;

    const parameters = await readParameters(params, draftParametersSchema);
    if (!parameters) return workshopValidationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopValidationHttpError('INVALID_REQUEST');
    }

    const body = await parseWorkshopValidationJson(
      request,
      submitDraftCommandSchemaV1,
    );
    if (!body.ok) return workshopValidationHttpError(body.code, body.status);
    if (body.value.data.draftId !== parameters.draftId) {
      return workshopValidationHttpError('INVALID_REQUEST');
    }

    try {
      const outcome = await dependencies.getRequestService().submitDraft(
        request,
        body.value,
        dependencies.environment,
      );
      return workshopSubmitDraftHttpResponse(outcome);
    } catch (error) {
      return mapWorkshopValidationHttpError(error);
    }
  }

  return Object.freeze({
    validateDraft,
    getValidationRun,
    submitDraft,
  });
}
