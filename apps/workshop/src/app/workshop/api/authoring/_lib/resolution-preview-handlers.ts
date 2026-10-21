import 'server-only';

import { workshopDraftResolutionPreviewSchemaV1 } from '@/modules/authoring/domain';
import {
  readDraftResolutionPreview,
  WorkshopDraftResolutionPreviewError,
} from '@/modules/authoring/server/draft-resolution-preview';
import { workshopReadOnlyRequestIdentity } from '@/modules/identity/server/read-only-request-identity';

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
      read: readDraftResolutionPreview,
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
