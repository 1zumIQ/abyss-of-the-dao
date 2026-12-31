import 'server-only';

import {
  projectWorkshopAuthoringDraftDiffTransport,
  workshopAuthoringDraftDiffTransportCodec,
  workshopEntryDetailsRequestSchema,
} from '@daoyuan/editor/authoring/domain';
import {
  readDraftDiff,
  WorkshopAuthoringDraftDiffError,
} from '@daoyuan/editor/authoring/server/draft-diff';
import { readDraftEntryDetails } from '@daoyuan/editor/authoring/server/entry-details';
import { readWorkshopQuery } from '@/app/workshop/_lib/query';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';

import {
  workshopAuthoringEnvelopeResponse,
  workshopAuthoringHttpError,
  workshopAuthoringHttpFailure,
} from './http';
import {
  preflightAuthoringRead,
  readDraftView,
  workshopAuthoringReadResponse,
  type DynamicParameters,
  type WorkshopDraftViewHandlerDependencies,
} from './read-http';
import { resolveDraftEntry } from './section-read-handlers';

function mapComparisonError(caught: unknown) {
  return caught instanceof WorkshopAuthoringDraftDiffError && caught.code === 'DRAFT_DIFF_CURRENT_INVALID'
    ? workshopAuthoringHttpFailure('DRAFT_DIFF_UNAVAILABLE')
    : workshopAuthoringHttpFailure('SERVICE_UNAVAILABLE');
}

/** `entryIds` and `fields` are comma-separated lists. */
function readEntryDetailsQuery(request: Request) {
  const values = readWorkshopQuery(request, ['entryIds', 'fields', 'offset']);
  if (!values) return null;
  const parsed = workshopEntryDetailsRequestSchema.safeParse({
    entryIds: values.get('entryIds')?.split(','),
    fields: values.get('fields')?.split(','),
    offset: values.has('offset') ? Number(values.get('offset')) : undefined,
  });
  return parsed.success ? parsed.data : null;
}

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
        respond: result => workshopAuthoringEnvelopeResponse(
          workshopAuthoringDraftDiffTransportCodec,
          projectWorkshopAuthoringDraftDiffTransport(result),
        ),
        mapError: mapComparisonError,
      },
    ),
    getEntryDetails(request: Request, params: Promise<DynamicParameters>): Promise<Response> {
      const query = readEntryDetailsQuery(request);
      if (query === null) {
        return Promise.resolve(
          preflightAuthoringRead(request, dependencies.environment, true) ?? workshopAuthoringHttpError('INVALID_REQUEST'),
        );
      }
      return readDraftView(request, params, dependencies, {
        operation: 'get_entry_details',
        parametersOperation: 'read_entry_details_parameters',
        allowQuery: true,
        read: (transaction, actor, draftId) => readDraftEntryDetails(transaction, actor, draftId, query, resolveDraftEntry),
        respond: (details) => workshopAuthoringReadResponse('entry details', details),
        mapError: mapComparisonError,
      });
    },
  });
}

export const workshopAuthoringDiffHttpHandlers = createWorkshopAuthoringDiffHttpHandlers({
  requestIdentity: workshopReadOnlyRequestIdentity,
  environment: process.env,
});
