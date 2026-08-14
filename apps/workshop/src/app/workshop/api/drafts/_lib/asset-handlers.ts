import 'server-only';

import {
  deleteDraftAssetCommandSchemaV1,
  deleteDraftCoverCommandSchemaV1,
  renameDraftAssetCommandSchemaV1,
  workshopDraftIdSchema,
} from '@/modules/authoring/domain';
import type {
  WorkshopAuthoringRequestService,
} from '@/modules/authoring/server/request-service';
import { assetIdSchema } from '@/modules/content/domain';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import { z } from 'zod';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
  projectWorkshopDraftAssetError,
  workshopDeletedDraftAssetHttpResponseSchemaV1,
  workshopDraftAssetError,
  workshopRenamedDraftAssetHttpResponseSchemaV1,
} from './asset-http';

const draftAssetParametersSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
  assetId: assetIdSchema,
});
const draftCoverParametersSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
});

type DynamicParameters = Readonly<Record<string, string>>;

export type WorkshopDraftAssetHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopAuthoringRequestService;
  environment: Readonly<Record<string, string | undefined>>;
}>;

function isWorkshopEnabled(
  environment: Readonly<Record<string, string | undefined>>,
): boolean {
  return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
}

async function readParameters(
  params: Promise<DynamicParameters>,
): Promise<z.infer<typeof draftAssetParametersSchema> | null> {
  try {
    const parsed = draftAssetParametersSchema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function createWorkshopDraftAssetHttpHandlers(
  dependencies: WorkshopDraftAssetHandlerDependencies,
) {
  function disabled(): Response | null {
    return isWorkshopEnabled(dependencies.environment)
      ? null
      : workshopDraftAssetError('NOT_FOUND', 404);
  }

  function assertMutationBoundary(request: Request): Response | null {
    const result = evaluateWorkshopBrowserMutation(
      request,
      dependencies.environment,
    );
    if (result.ok) return null;
    return result.reason === 'CONFIGURATION_INVALID'
      ? workshopDraftAssetError('SERVICE_UNAVAILABLE', 503)
      : workshopDraftAssetError('FORBIDDEN', 403);
  }

  async function renameAsset(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const parameters = await readParameters(params);
    if (!parameters) return workshopDraftAssetError('NOT_FOUND', 404);
    if (!hasNoQueryParameters(request)) {
      return workshopDraftAssetError('INVALID_REQUEST', 400);
    }
    const body = await parseWorkshopJson(request, renameDraftAssetCommandSchemaV1);
    if (!body.ok) return workshopDraftAssetError(body.code, body.status);
    if (
      body.value.data.draftId !== parameters.draftId
      || body.value.data.assetId !== parameters.assetId
    ) {
      return workshopDraftAssetError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService().renameAsset(
        request,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopRenamedDraftAssetHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
        data: result,
      }, {
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'rename_draft_asset',
        projectWorkshopDraftAssetError,
        request,
      );
    }
  }

  async function deleteAsset(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const parameters = await readParameters(params);
    if (!parameters) return workshopDraftAssetError('NOT_FOUND', 404);
    if (!hasNoQueryParameters(request)) {
      return workshopDraftAssetError('INVALID_REQUEST', 400);
    }
    const body = await parseWorkshopJson(request, deleteDraftAssetCommandSchemaV1);
    if (!body.ok) return workshopDraftAssetError(body.code, body.status);
    if (
      body.value.data.draftId !== parameters.draftId
      || body.value.data.assetId !== parameters.assetId
    ) {
      return workshopDraftAssetError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService().deleteAsset(
        request,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopDeletedDraftAssetHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
        data: result,
      }, {
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'delete_draft_asset',
        projectWorkshopDraftAssetError,
        request,
      );
    }
  }

  async function deleteCover(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const parameters = draftCoverParametersSchema.safeParse(await params);
    if (!parameters.success) return workshopDraftAssetError('NOT_FOUND', 404);
    if (!hasNoQueryParameters(request)) {
      return workshopDraftAssetError('INVALID_REQUEST', 400);
    }
    const body = await parseWorkshopJson(request, deleteDraftCoverCommandSchemaV1);
    if (!body.ok) return workshopDraftAssetError(body.code, body.status);
    if (body.value.data.draftId !== parameters.data.draftId) {
      return workshopDraftAssetError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService().deleteCover(
        request,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopDeletedDraftAssetHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
        data: result,
      }, {
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'delete_draft_cover',
        projectWorkshopDraftAssetError,
        request,
      );
    }
  }

  return Object.freeze({ renameAsset, deleteAsset, deleteCover });
}
