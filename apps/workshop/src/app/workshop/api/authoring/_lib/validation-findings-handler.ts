import 'server-only';

import { workshopDraftLocatorSchema } from '@daoyuan/editor/domain/contracts';
import { readAuthoringValidationFindings } from '@daoyuan/editor/authoring/server/editor-query';
import { createVerifiedValidationReportCache } from '@daoyuan/editor/authoring/server/verified-validation-reports';
import { workshopValidationCatalog } from '@/platform/validation/catalog';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { readWorkshopRouteParameters } from '../../_lib/http';

import { workshopAuthoringHttpError } from './http';
import {
  preflightAuthoringRead,
  respondAuthoringRead,
  workshopAuthoringReadResponse,
  type DynamicParameters,
} from './read-http';

const findingsOffsetSchema = z.coerce.number().int().nonnegative().safe();

/** Pages of one report share its verification within this process. */
const verifiedReports = createVerifiedValidationReportCache();

function readFindingsOffset(request: Request): number | null {
  const search = new URL(request.url).searchParams;
  if ([...search.keys()].some((key) => key !== 'offset')) return null;
  const values = search.getAll('offset');
  if (values.length > 1) return null;
  const parsed = findingsOffsetSchema.safeParse(values[0] ?? 0);
  return parsed.success ? parsed.data : null;
}

export function getWorkshopAuthoringValidationFindings(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const rejected = preflightAuthoringRead(request, process.env, true);
    if (rejected) return rejected;
    const parameters = yield* readWorkshopRouteParameters(params, workshopDraftLocatorSchema);
    const offset = readFindingsOffset(request);
    if (!parameters || offset === null) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    return yield* portStep(() => respondAuthoringRead('get_validation_findings', request, () => runPromise(Effect.gen(function* () {
      const outcome = yield* portStep(() => workshopReadOnlyRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => readAuthoringValidationFindings(
          transaction,
          actor,
          { draftId: parameters.draftId, offset },
          { validationCatalog: workshopValidationCatalog, verifiedReports },
        ),
        process.env,
      ));
      return outcome?.result
        ? workshopAuthoringReadResponse('validation findings', outcome.result)
        : workshopAuthoringHttpError('NOT_FOUND', 404);
    }))));
  }));
}
