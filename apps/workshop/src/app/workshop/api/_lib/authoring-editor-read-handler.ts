import 'server-only';

import { workshopAuthoringEditorReadModelSchemaV1 } from '@/modules/authoring/domain/editor-read-model';
import { workshopDraftIdSchema } from '@/modules/authoring/domain/contracts';
import { readAuthoringEditorShell } from '@/modules/authoring/server/editor-query';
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
