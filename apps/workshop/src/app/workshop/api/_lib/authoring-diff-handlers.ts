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

import {
  workshopAuthoringDataResponse,
  workshopAuthoringHttpError,
} from './authoring-http';
import { hasNoQueryParameters, hasNoRequestBody } from './http';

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
    } catch {
      return workshopAuthoringHttpError('NOT_FOUND', 404);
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
      if (error instanceof WorkshopAuthoringDraftDiffError) {
        return error.code === 'DRAFT_DIFF_CURRENT_INVALID'
          ? workshopAuthoringHttpError('DRAFT_DIFF_UNAVAILABLE', 422)
          : workshopAuthoringHttpError('SERVICE_UNAVAILABLE', 503);
      }
      return workshopAuthoringHttpError('SERVICE_UNAVAILABLE', 503);
    }
  }

  return Object.freeze({ getDraftDiff });
}
