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
import { hasNoQueryParameters } from '@/app/workshop/api/_lib/http';
import {
  WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
  WORKSHOP_VALIDATION_NO_STORE_HEADERS,
  projectWorkshopValidationHttpError,
  workshopValidationHttpError,
} from '@/app/workshop/api/validation/_lib/http';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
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

  let parameters: z.infer<typeof validationRunParametersSchema>;
  try {
    const parsed = validationRunParametersSchema.safeParse(await params);
    if (!parsed.success) return workshopValidationHttpError('NOT_FOUND');
    parameters = parsed.data;
  }
  catch {
    return workshopValidationHttpError('NOT_FOUND');
  }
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
      { headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS },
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
