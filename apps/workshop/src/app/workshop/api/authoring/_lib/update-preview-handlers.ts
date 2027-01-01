import 'server-only';

import { readDraftUpdatePreview } from '@daoyuan/editor/authoring/server/update-preview';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { workshopValidationReplacementOriginals } from '@/platform/replacements/runtime';
import { workshopValidationCatalog } from '@/platform/validation/catalog';

import { workshopAuthoringHttpFailure } from './http';
import { readDraftView, workshopAuthoringReadResponse, type DynamicParameters } from './read-http';
import { resolveDraftEntry } from './section-read-handlers';

/** Previews an update with the catalog and originals that validation reads. */
export function getWorkshopDraftUpdatePreview(request: Request, params: Promise<DynamicParameters>): Promise<Response> {
  return readDraftView(request, params, {
    requestIdentity: workshopReadOnlyRequestIdentity,
    environment: process.env,
  }, {
    operation: 'get_update_preview',
    parametersOperation: 'read_update_preview_parameters',
    read: (transaction, actor, draftId) => readDraftUpdatePreview(transaction, actor, draftId, {
      catalog: workshopValidationCatalog,
      createOriginalReader: workshopValidationReplacementOriginals,
      resolve: resolveDraftEntry,
    }),
    respond: (preview) => workshopAuthoringReadResponse('update preview', preview),
    mapError: () => workshopAuthoringHttpFailure('SERVICE_UNAVAILABLE'),
  });
}
