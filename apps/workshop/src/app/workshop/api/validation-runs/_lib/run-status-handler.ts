import 'server-only';

import {
  getValidationRunCommandSchemaV1,
  validationRunIdSchema,
  workshopAuthorValidationRunTransportResponseSchemaV1,
  WorkshopValidationError,
} from '@daoyuan/validation/domain';
import {
  projectWorkshopAuthorValidationRunTransport,
} from '@daoyuan/validation/server/author-transport';
import {
  readCurrentWorkshopValidationRun,
} from '@/platform/validation/run-read';
import {
  workshopReadOnlyRequestIdentity,
} from '@/app/workshop/_lib/read-only-request-identity';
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
import { z } from 'zod';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type DynamicParameters = Readonly<Record<string, string>>;

const validationRunParametersSchema = z.strictObject({
  runId: validationRunIdSchema,
});

export function handleWorkshopValidationRunStatus(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopValidationHttpError('NOT_FOUND');
    }

    const parameters = yield* readWorkshopRouteParameters(params, validationRunParametersSchema);
    if (!parameters) return workshopValidationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopValidationHttpError('INVALID_REQUEST');
    }

    return yield* portStep(() => respondWorkshopRoute('validation', Effect.gen(function* () {
      const command = getValidationRunCommandSchemaV1.parse({
        schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
        data: { validationRunId: parameters.runId },
      });
      const outcome = yield* portStep(() => workshopReadOnlyRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => readCurrentWorkshopValidationRun(
          actor,
          transaction,
          command.data.validationRunId,
        ),
        process.env,
      ));
      if (!outcome) {
        return yield* Effect.fail(new WorkshopValidationError(
          'VALIDATION_RUN_NOT_FOUND',
          'The requested Workshop validation run does not exist',
        ));
      }
      return workshopBrowserJsonResponse(
        workshopAuthorValidationRunTransportResponseSchemaV1,
        {
          schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
          data: projectWorkshopAuthorValidationRunTransport(outcome.result),
        },
        { headers: WORKSHOP_API_NO_STORE_HEADERS },
      );
    }), {
      request,
      subsystem: 'validation',
      operation: 'get_validation_run',
      project: projectWorkshopValidationHttpError,
    }));
  }));
}
