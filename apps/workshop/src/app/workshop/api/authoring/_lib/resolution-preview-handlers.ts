import 'server-only';

import { workshopDraftResolutionPreviewSchemaV1 } from '@daoyuan/editor/authoring/domain';
import {
  readDraftResolutionPreview,
  WorkshopDraftResolutionPreviewError,
} from '@daoyuan/editor/authoring/server/draft-resolution-preview';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { workshopValidationCatalog } from '@/platform/validation/catalog';

import {
  workshopAuthoringDataResponse,
  workshopAuthoringHttpFailure,
} from './http';
import {
  readDraftView,
  type DynamicParameters,
  type WorkshopDraftViewHandlerDependencies,
} from './read-http';

export function createWorkshopAuthoringResolutionPreviewHttpHandlers(
  dependencies: WorkshopDraftViewHandlerDependencies,
) {
  return Object.freeze({
    getResolutionPreview: (
      request: Request,
      params: Promise<DynamicParameters>,
    ) => readDraftView(request, params, dependencies, {
      operation: 'get_resolution_preview',
      parametersOperation: 'read_resolution_preview_parameters',
      read: (transaction, actor, draftId) => readDraftResolutionPreview(
        transaction, actor, draftId, workshopValidationCatalog,
      ),
      respond: result => workshopAuthoringDataResponse(
        workshopDraftResolutionPreviewSchemaV1,
        result,
      ),
      mapError: caught => caught instanceof WorkshopDraftResolutionPreviewError
        ? workshopAuthoringHttpFailure('DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE', 422)
        : workshopAuthoringHttpFailure('SERVICE_UNAVAILABLE', 503),
    }),
  });
}

export const workshopAuthoringResolutionPreviewHttpHandlers =
  createWorkshopAuthoringResolutionPreviewHttpHandlers({
    requestIdentity: workshopReadOnlyRequestIdentity,
    environment: process.env,
  });
