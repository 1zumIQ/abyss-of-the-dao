import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import {
  projectWorkshopValidationHttpError,
  WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
  WORKSHOP_VALIDATION_NO_STORE_HEADERS,
  workshopValidationHttpError,
} from '@/app/workshop/api/validation/_lib/http';
import {
  restartWorkshopValidationCommandSchemaV1,
  validationRunIdSchema,
  workshopValidationRestartMutationSchemaV1,
  workshopValidationRestartResponseSchemaV1,
} from '@/modules/validation/domain';
import type {
  WorkshopValidationManualRestartRequestService,
} from '@/modules/validation/server/manual-restart-request-service';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

const validationParametersSchema = z.strictObject({
  validationRunId: validationRunIdSchema,
});

const validationRestartBodySchemaV1 = createEnvelopeSchema(
  WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
  z.object({ clientRequestId: z.uuidv7() }),
);

export type WorkshopValidationManualRestartHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  getRequestService: () => WorkshopValidationManualRestartRequestService;
}>;

async function readParameters(
  params: Promise<DynamicParameters>,
): Promise<z.infer<typeof validationParametersSchema> | null> {
  try {
    const parsed = validationParametersSchema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function createWorkshopValidationManualRestartHttpHandler(
  dependencies: WorkshopValidationManualRestartHandlerDependencies,
) {
  return async function restartValidation(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopValidationHttpError('NOT_FOUND');
    }
    const mutationBoundary = evaluateWorkshopBrowserMutation(
      request,
      dependencies.environment,
    );
    if (!mutationBoundary.ok) {
      return workshopValidationHttpError(
        mutationBoundary.reason === 'CONFIGURATION_INVALID'
          ? 'SERVICE_UNAVAILABLE'
          : 'FORBIDDEN',
      );
    }
    const parameters = await readParameters(params);
    if (!parameters) return workshopValidationHttpError('NOT_FOUND');
    if (request.method !== 'POST' || !hasNoQueryParameters(request)) {
      return workshopValidationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(
      request,
      validationRestartBodySchemaV1,
    );
    if (!body.ok) {
      return workshopValidationHttpError(body.code, body.status);
    }

    try {
      const command = restartWorkshopValidationCommandSchemaV1.parse({
        schemaVersion: body.value.schemaVersion,
        data: {
          validationRunId: parameters.validationRunId,
          clientRequestId: body.value.data.clientRequestId,
        },
      });
      const mutation = workshopValidationRestartMutationSchemaV1.parse(
        await dependencies.getRequestService().restartValidation(
          request,
          command.data,
          dependencies.environment,
        ),
      );
      return workshopBrowserJsonResponse(
        workshopValidationRestartResponseSchemaV1,
        {
          schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
          data: mutation.value,
        },
        {
          status: mutation.changed ? 201 : 200,
          headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
        },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'validation',
        'restart_validation',
        projectWorkshopValidationHttpError,
        request,
      );
    }
  };
}
