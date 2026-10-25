import 'server-only';

import {
  getValidationRunCommandSchemaV1,
  validationRunIdSchema,
  workshopAuthorValidationRunTransportResponseSchemaV1,
  WorkshopValidationError,
} from '@/modules/validation/domain';
import {
  projectWorkshopAuthorValidationRunTransport,
} from '@/modules/validation/server/author-transport';
import {
  readCurrentWorkshopValidationRun,
} from '@/modules/validation/server/run-read';
import {
  workshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/read-only-request-identity';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import {
  WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
  projectWorkshopValidationHttpError,
  workshopValidationHttpError,
} from '@/app/workshop/api/validation/_lib/http';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import { z } from 'zod';

type DynamicParameters = Readonly<Record<string, string>>;

const validationRunParametersSchema = z.strictObject({
  runId: validationRunIdSchema,
});

export async function handleWorkshopValidationRunStatus(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopValidationHttpError('NOT_FOUND');
  }

  const parameters = await readWorkshopRouteParameters(params, validationRunParametersSchema);
  if (!parameters) return workshopValidationHttpError('NOT_FOUND');
  if (!hasNoQueryParameters(request)) {
    return workshopValidationHttpError('INVALID_REQUEST');
  }

  try {
    const command = getValidationRunCommandSchemaV1.parse({
      schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
      data: { validationRunId: parameters.runId },
    });
    const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => readCurrentWorkshopValidationRun(
        actor,
        transaction,
        command.data.validationRunId,
      ),
      process.env,
    );
    if (!outcome) {
      throw new WorkshopValidationError(
        'VALIDATION_RUN_NOT_FOUND',
        'The requested Workshop validation run does not exist',
      );
    }
    return workshopBrowserJsonResponse(
      workshopAuthorValidationRunTransportResponseSchemaV1,
      {
        schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
        data: projectWorkshopAuthorValidationRunTransport(outcome.result),
      },
      { headers: WORKSHOP_API_NO_STORE_HEADERS },
    );
  }
  catch (error) {
    return mapAndReportWorkshopHttpFailure(
      error,
      'validation',
      'get_validation_run',
      projectWorkshopValidationHttpError,
      request,
    );
  }
}
