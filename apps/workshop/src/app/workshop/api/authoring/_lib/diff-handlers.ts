import 'server-only';

import {
  projectWorkshopAuthoringDraftDiffTransport,
  workshopAuthoringDraftDiffTransportSchemaV1,
} from '@daoyuan/editor/authoring/domain';
import {
  readDraftDiff,
  WorkshopAuthoringDraftDiffError,
} from '@daoyuan/editor/authoring/server/draft-diff';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';

import {
  workshopAuthoringDataResponse,
  workshopAuthoringHttpFailure,
} from './http';
import {
  readDraftView,
  type DynamicParameters,
  type WorkshopDraftViewHandlerDependencies,
} from './read-http';

export function createWorkshopAuthoringDiffHttpHandlers(
  dependencies: WorkshopDraftViewHandlerDependencies,
) {
  return Object.freeze({
    getDraftDiff: (request: Request, params: Promise<DynamicParameters>) => readDraftView(
      request,
      params,
      dependencies,
      {
        operation: 'get_draft_diff',
        parametersOperation: 'read_draft_diff_parameters',
        read: readDraftDiff,
        respond: result => workshopAuthoringDataResponse(
          workshopAuthoringDraftDiffTransportSchemaV1,
          projectWorkshopAuthoringDraftDiffTransport(result),
        ),
        mapError: caught => (
          caught instanceof WorkshopAuthoringDraftDiffError
          && caught.code === 'DRAFT_DIFF_CURRENT_INVALID'
            ? workshopAuthoringHttpFailure('DRAFT_DIFF_UNAVAILABLE', 422)
            : workshopAuthoringHttpFailure('SERVICE_UNAVAILABLE', 503)
        ),
      },
    ),
  });
}

export const workshopAuthoringDiffHttpHandlers = createWorkshopAuthoringDiffHttpHandlers({
  requestIdentity: workshopReadOnlyRequestIdentity,
  environment: process.env,
});
