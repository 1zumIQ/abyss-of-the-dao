import 'server-only';

import {
  deleteDraftAssetCommandSchemaV1,
  renameDraftAssetCommandSchemaV1,
  workshopDraftIdSchema,
} from '@/modules/authoring/domain';
import type { WorkshopAuthoringRequestService } from '@/modules/authoring/server';
import { assetIdSchema } from '@/modules/content/domain';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import { z } from 'zod';

import {
  WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
  mapWorkshopDraftAssetError,
  workshopDeletedDraftAssetHttpResponseSchemaV1,
  workshopDraftAssetError,
  workshopRenamedDraftAssetHttpResponseSchemaV1,
} from './asset-http';

const draftAssetParametersSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
  assetId: assetIdSchema,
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

  async function renameAsset(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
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
      return Response.json(workshopRenamedDraftAssetHttpResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
        data: result,
      }), {
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopDraftAssetError(error);
    }
  }

  async function deleteAsset(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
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
      return Response.json(workshopDeletedDraftAssetHttpResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
        data: result,
      }), {
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopDraftAssetError(error);
    }
  }

  return Object.freeze({ renameAsset, deleteAsset });
}
