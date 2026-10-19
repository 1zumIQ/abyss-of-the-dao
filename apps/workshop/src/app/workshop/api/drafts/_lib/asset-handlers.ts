import 'server-only';

import {
  deleteDraftAssetBodySchemaV1,
  deleteDraftAssetCommandSchemaV1,
  deleteDraftCoverBodySchemaV1,
  deleteDraftCoverCommandSchemaV1,
  renameDraftAssetBodySchemaV1,
  renameDraftAssetCommandSchemaV1,
  workshopDraftIdSchema,
} from '@/modules/authoring/domain';
import type {
  WorkshopAuthoringRequestService,
} from '@/modules/authoring/server/request-service';
import { assetIdSchema } from '@/modules/content/domain';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import {
  evaluateWorkshopBrowserMutation,
  reportWorkshopBrowserMutationConfigurationFailure,
} from '@/app/workshop/api/_lib/browser-mutation';
import { runFailurePhase, runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import { z } from 'zod';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import {
  createWorkshopAuthoringRequestRuntime,
} from '@/modules/authoring/server/runtime';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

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

async function readParameters<Parameters>(
  params: Promise<DynamicParameters>,
  schema: z.ZodType<Parameters>,
): Promise<Parameters | null> {
  try {
    const parsed = schema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function assembleCommand<Command>(
  schema: z.ZodType<Command>,
  body: Readonly<{ schemaVersion: 1; data: object }>,
  locator: object,
): Command {
  return schema.parse({
    schemaVersion: body.schemaVersion,
    data: { ...body.data, ...locator },
  });
}

export function createWorkshopDraftAssetHttpHandlers(
  dependencies: WorkshopDraftAssetHandlerDependencies,
) {
  function disabled(): Response | null {
    return isWorkshopEnabled(dependencies.environment)
      ? null
      : workshopDraftAssetError('NOT_FOUND', 404);
  }

  function assertMutationBoundary(request: Request, operation: string): Response | null {
    const result = evaluateWorkshopBrowserMutation(
      request,
      dependencies.environment,
    );
    if (result.ok) return null;
    return result.reason === 'CONFIGURATION_INVALID'
      ? reportWorkshopBrowserMutationConfigurationFailure(
        request,
        workshopDraftAssetError('SERVICE_UNAVAILABLE', 503),
        'authoring',
        operation,
      )
      : workshopDraftAssetError('FORBIDDEN', 403);
  }

  async function renameAsset(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request, 'rename_draft_asset');
    if (denied) return denied;
    const parameters = await readParameters(params, draftAssetParametersSchema);
    if (!parameters) return workshopDraftAssetError('NOT_FOUND', 404);
    if (!hasNoQueryParameters(request)) {
      return workshopDraftAssetError('INVALID_REQUEST', 400);
    }
    try {
      const body = await runFailurePhase('request_decode', () => parseWorkshopJson(
        request, renameDraftAssetBodySchemaV1,
      ));
      if (!body.ok) return workshopDraftAssetError(body.code, body.status);
      const command = runFailurePhaseSync('request_decode', () => assembleCommand(
        renameDraftAssetCommandSchemaV1, body.value, parameters,
      ));
      const service = runFailurePhaseSync(
        'runtime_initialization', () => dependencies.getRequestService(),
      );
      const result = await service.renameAsset(
        request,
        command,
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
    const denied = assertMutationBoundary(request, 'delete_draft_asset');
    if (denied) return denied;
    const parameters = await readParameters(params, draftAssetParametersSchema);
    if (!parameters) return workshopDraftAssetError('NOT_FOUND', 404);
    if (!hasNoQueryParameters(request)) {
      return workshopDraftAssetError('INVALID_REQUEST', 400);
    }
    try {
      const body = await runFailurePhase('request_decode', () => parseWorkshopJson(
        request, deleteDraftAssetBodySchemaV1,
      ));
      if (!body.ok) return workshopDraftAssetError(body.code, body.status);
      const command = runFailurePhaseSync('request_decode', () => assembleCommand(
        deleteDraftAssetCommandSchemaV1, body.value, parameters,
      ));
      const service = runFailurePhaseSync(
        'runtime_initialization', () => dependencies.getRequestService(),
      );
      const result = await service.deleteAsset(
        request,
        command,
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
    const denied = assertMutationBoundary(request, 'delete_draft_cover');
    if (denied) return denied;
    const parameters = await readParameters(params, draftCoverParametersSchema);
    if (!parameters) return workshopDraftAssetError('NOT_FOUND', 404);
    if (!hasNoQueryParameters(request)) {
      return workshopDraftAssetError('INVALID_REQUEST', 400);
    }
    try {
      const body = await runFailurePhase('request_decode', () => parseWorkshopJson(
        request, deleteDraftCoverBodySchemaV1,
      ));
      if (!body.ok) return workshopDraftAssetError(body.code, body.status);
      const command = runFailurePhaseSync('request_decode', () => assembleCommand(
        deleteDraftCoverCommandSchemaV1, body.value, parameters,
      ));
      const service = runFailurePhaseSync(
        'runtime_initialization', () => dependencies.getRequestService(),
      );
      const result = await service.deleteCover(
        request,
        command,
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

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: ReturnType<typeof createWorkshopAuthoringRequestRuntime> | undefined;

export const workshopDraftAssetHttpHandlers = createWorkshopDraftAssetHttpHandlers({
  getRequestService: () => (
    requestService ??= createWorkshopAuthoringRequestRuntime(requestIdentity)
  ),
  environment: process.env,
});
