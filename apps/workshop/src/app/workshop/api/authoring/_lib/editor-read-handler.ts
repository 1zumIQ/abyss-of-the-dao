import 'server-only';

import { workshopDraftLocatorSchema } from '@daoyuan/editor/domain/contracts';
import { readAuthoringEditorShell } from '@daoyuan/editor/authoring/server/editor-query';
import { workshopValidationCatalog } from '@/platform/validation/catalog';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { readWorkshopRouteParameters } from '../../_lib/http';

import { workshopAuthoringHttpError } from './http';
import {
  preflightAuthoringRead,
  respondAuthoringRead,
  workshopAuthoringReadResponse,
  type DynamicParameters,
} from './read-http';

export async function getWorkshopAuthoringEditor(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const rejected = preflightAuthoringRead(request, process.env);
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, workshopDraftLocatorSchema);
  if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
  return respondAuthoringRead('get_editor_shell', request, async () => {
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
  });
}
