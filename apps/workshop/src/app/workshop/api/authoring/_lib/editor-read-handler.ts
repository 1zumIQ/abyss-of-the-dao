import 'server-only';

import { workshopDraftIdSchema } from '@daoyuan/editor/domain/contracts';
import { readAuthoringEditorShell } from '@daoyuan/editor/authoring/server/editor-query';
import { workshopValidationCatalog } from '@/platform/validation/catalog';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { z } from 'zod';
import { readWorkshopRouteParameters } from '../../_lib/http';

import { workshopAuthoringHttpError } from './http';
import {
  preflightAuthoringRead,
  reportAuthoringReadError,
  workshopAuthoringReadResponse,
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
      ? workshopAuthoringReadResponse('editor shell', outcome.result)
      : workshopAuthoringHttpError('NOT_FOUND', 404);
  } catch (error) {
    return reportAuthoringReadError(error, 'get_editor_shell', request);
  }
}
