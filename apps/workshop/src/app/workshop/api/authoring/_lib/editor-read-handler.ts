import 'server-only';

import { workshopDraftLocatorSchema } from '@daoyuan/editor/domain/contracts';
import { readAuthoringEditorShell } from '@daoyuan/editor/authoring/server/editor-query';
import { workshopValidationCatalog } from '@/platform/validation/catalog';
import { editorValidationUnavailableReporter } from '@/app/workshop/_lib/editor-validation-unavailable';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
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

export function getWorkshopAuthoringEditor(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const rejected = preflightAuthoringRead(request, process.env);
    if (rejected) return rejected;
    const parameters = yield* readWorkshopRouteParameters(params, workshopDraftLocatorSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    return yield* portStep(() => respondAuthoringRead('get_editor_shell', request, () => runPromise(Effect.gen(function* () {
      const outcome = yield* portStep(() => workshopReadOnlyRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => readAuthoringEditorShell(
          transaction,
          actor,
          parameters.draftId,
          {
            validationCatalog: workshopValidationCatalog,
            reportValidationUnavailable: editorValidationUnavailableReporter(request, 'route'),
          },
        ),
        process.env,
      ));
      return outcome?.result
        ? workshopAuthoringReadResponse('editor shell', outcome.result)
        : workshopAuthoringHttpError('NOT_FOUND', 404);
    }))));
  }));
}
