import 'server-only';

import { workshopDraftIdSchema } from '@/modules/authoring/domain/contracts';
import { workshopAuthoringValidationFindingsPageSchemaV1 } from '@/modules/authoring/domain/editor-read-model';
import { readAuthoringValidationFindings } from '@/modules/authoring/server/editor-query';
import { workshopReadOnlyRequestIdentity } from '@/modules/identity/server/read-only-request-identity';
import { z } from 'zod';
import { readWorkshopRouteParameters } from './http';

import {
  workshopAuthoringDataResponse,
  workshopAuthoringHttpError,
} from './authoring-http';
import {
  preflightAuthoringRead,
  reportAuthoringReadError,
  type DynamicParameters,
} from './authoring-read-http';

const draftParametersSchema = z.strictObject({ draftId: workshopDraftIdSchema });
const findingsOffsetSchema = z.coerce.number().int().nonnegative().safe();

function readFindingsOffset(request: Request): number | null {
  const search = new URL(request.url).searchParams;
  if ([...search.keys()].some((key) => key !== 'offset')) return null;
  const values = search.getAll('offset');
  if (values.length > 1) return null;
  const parsed = findingsOffsetSchema.safeParse(values[0] ?? 0);
  return parsed.success ? parsed.data : null;
}

export async function getWorkshopAuthoringValidationFindings(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const rejected = preflightAuthoringRead(request, process.env, true);
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, draftParametersSchema);
  const offset = readFindingsOffset(request);
  if (!parameters || offset === null) {
    return workshopAuthoringHttpError('INVALID_REQUEST', 400);
  }
  try {
    const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => readAuthoringValidationFindings(
        transaction,
        actor,
        { draftId: parameters.draftId, offset },
      ),
      process.env,
    );
    return outcome?.result
      ? workshopAuthoringDataResponse(
          workshopAuthoringValidationFindingsPageSchemaV1,
          outcome.result,
        )
      : workshopAuthoringHttpError('NOT_FOUND', 404);
  } catch (error) {
    return reportAuthoringReadError(error, 'get_validation_findings', request);
  }
}
