import 'server-only';

import {
  projectWorkshopAuthoringDraftDiffTransport,
  workshopAuthoringDraftDiffTransportSchemaV1,
  workshopDraftIdSchema,
} from '@/modules/authoring/domain';
import {
  WorkshopAuthoringDraftDiffError,
  type WorkshopAuthoringDraftDiffRequestService,
} from '@/modules/authoring/server/draft-diff';
import { z } from 'zod';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  workshopAuthoringDataResponse,
  workshopAuthoringHttpFailure,
  workshopAuthoringHttpError,
} from './authoring-http';
import { hasNoQueryParameters, hasNoRequestBody } from './http';
import {
  createWorkshopAuthoringDraftDiffRuntime,
} from '@/modules/authoring/server/draft-diff-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

type DynamicParameters = Readonly<Record<string, string | readonly string[]>>;
const parametersSchema = z.strictObject({ draftId: workshopDraftIdSchema });

export type WorkshopAuthoringDiffHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopAuthoringDraftDiffRequestService;
  environment: Readonly<Record<string, string | undefined>>;
}>;

export function createWorkshopAuthoringDiffHttpHandlers(
  dependencies: WorkshopAuthoringDiffHandlerDependencies,
) {
  async function getDraftDiff(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopAuthoringHttpError('NOT_FOUND', 404);
    }
    if (
      request.method !== 'GET'
      || !hasNoQueryParameters(request)
      || !hasNoRequestBody(request)
    ) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    let rawParameters: DynamicParameters;
    try {
      rawParameters = await params;
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'read_draft_diff_parameters',
        () => workshopAuthoringHttpFailure('NOT_FOUND', 404),
        request,
      );
    }
    const parsed = parametersSchema.safeParse(rawParameters);
    if (!parsed.success) return workshopAuthoringHttpError('NOT_FOUND', 404);

    try {
      const result = await dependencies.getRequestService().getDraftDiff(
        request,
        parsed.data.draftId,
        dependencies.environment,
      );
      return result === null
        ? workshopAuthoringHttpError('NOT_FOUND', 404)
        : workshopAuthoringDataResponse(
            workshopAuthoringDraftDiffTransportSchemaV1,
            projectWorkshopAuthoringDraftDiffTransport(result),
          );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'get_draft_diff',
        (caught) => {
          if (caught instanceof WorkshopAuthoringDraftDiffError) {
            return caught.code === 'DRAFT_DIFF_CURRENT_INVALID'
              ? workshopAuthoringHttpFailure('DRAFT_DIFF_UNAVAILABLE', 422)
              : workshopAuthoringHttpFailure('SERVICE_UNAVAILABLE', 503);
          }
          return workshopAuthoringHttpFailure('SERVICE_UNAVAILABLE', 503);
        },
        request,
      );
    }
  }

  return Object.freeze({ getDraftDiff });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: ReturnType<typeof createWorkshopAuthoringDraftDiffRuntime> | undefined;

export const workshopAuthoringDiffHttpHandlers = createWorkshopAuthoringDiffHttpHandlers({
  getRequestService: () => (
    requestService ??= createWorkshopAuthoringDraftDiffRuntime(requestIdentity)
  ),
  environment: process.env,
});
