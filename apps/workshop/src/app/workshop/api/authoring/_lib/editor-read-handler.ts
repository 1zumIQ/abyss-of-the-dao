import 'server-only';

import { workshopAuthoringEditorReadModelSchemaV1 } from '@daoyuan/editor/authoring/domain/editor-read-model';
import { workshopDraftIdSchema } from '@daoyuan/editor/domain/contracts';
import { readAuthoringEditorShell } from '@daoyuan/editor/authoring/server/editor-query';
import { workshopValidationCatalog } from '@/platform/validation/catalog';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { z } from 'zod';
import { readWorkshopRouteParameters } from '../../_lib/http';

import {
  workshopAuthoringDataResponse,
  workshopAuthoringHttpError,
} from './http';
import {
  preflightAuthoringRead,
  reportAuthoringReadError,
  type DynamicParameters,
} from './read-http';

const draftParametersSchema = z.strictObject({ draftId: workshopDraftIdSchema });

export async function getWorkshopAuthoringEditor(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const rejected = preflightAuthoringRead(request, process.env);
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, draftParametersSchema);
  if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
  try {
    const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => readAuthoringEditorShell(
        transaction,
        actor,
        parameters.draftId,
        { validationCatalog: workshopValidationCatalog },
      ),
      process.env,
    );
    return outcome?.result
      ? workshopAuthoringDataResponse(
          workshopAuthoringEditorReadModelSchemaV1,
          outcome.result,
        )
      : workshopAuthoringHttpError('NOT_FOUND', 404);
  } catch (error) {
    return reportAuthoringReadError(error, 'get_editor_shell', request);
  }
}
