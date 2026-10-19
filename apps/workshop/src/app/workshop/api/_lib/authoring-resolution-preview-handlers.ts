import 'server-only';

import {
  workshopDraftIdSchema,
  workshopDraftResolutionPreviewSchemaV1,
} from '@/modules/authoring/domain';
import {
  WorkshopDraftResolutionPreviewError,
  type WorkshopDraftResolutionPreviewRequestService,
} from '@/modules/authoring/server/draft-resolution-preview';
import { z } from 'zod';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  workshopAuthoringDataResponse,
  workshopAuthoringHttpFailure,
  workshopAuthoringHttpError,
} from './authoring-http';
import { hasNoQueryParameters, hasNoRequestBody } from './http';
import {
  createWorkshopAuthoringResolutionPreviewRuntime,
} from '@/modules/authoring/server/resolution-preview-runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

type DynamicParameters = Readonly<Record<string, string | readonly string[]>>;

const parametersSchema = z.strictObject({ draftId: workshopDraftIdSchema });

export type WorkshopAuthoringResolutionPreviewHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopDraftResolutionPreviewRequestService;
  environment: Readonly<Record<string, string | undefined>>;
}>;

export function createWorkshopAuthoringResolutionPreviewHttpHandlers(
  dependencies: WorkshopAuthoringResolutionPreviewHandlerDependencies,
) {
  async function getResolutionPreview(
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
        'read_resolution_preview_parameters',
        () => workshopAuthoringHttpFailure('NOT_FOUND', 404),
        request,
      );
    }
    const parsed = parametersSchema.safeParse(rawParameters);
    if (!parsed.success) return workshopAuthoringHttpError('NOT_FOUND', 404);

    try {
      const result = await dependencies.getRequestService().getResolutionPreview(
        request,
        parsed.data.draftId,
        dependencies.environment,
      );
      return result === null
        ? workshopAuthoringHttpError('NOT_FOUND', 404)
        : workshopAuthoringDataResponse(
            workshopDraftResolutionPreviewSchemaV1,
            result,
          );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'get_resolution_preview',
        caught => caught instanceof WorkshopDraftResolutionPreviewError
          ? workshopAuthoringHttpFailure('DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE', 422)
          : workshopAuthoringHttpFailure('SERVICE_UNAVAILABLE', 503),
        request,
      );
    }
  }

  return Object.freeze({ getResolutionPreview });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService:
  ReturnType<typeof createWorkshopAuthoringResolutionPreviewRuntime> | undefined;

export const workshopAuthoringResolutionPreviewHttpHandlers =
  createWorkshopAuthoringResolutionPreviewHttpHandlers({
    getRequestService: () => (
      requestService ??= createWorkshopAuthoringResolutionPreviewRuntime(
        requestIdentity,
      )
    ),
    environment: process.env,
  });
