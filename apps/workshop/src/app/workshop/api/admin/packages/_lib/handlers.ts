import 'server-only';

import {
  restoreWorkshopPackageCommandSchemaV1,
  softDeleteWorkshopPackageCommandSchemaV1,
  projectWorkshopPackageModerationHttpMutation,
  workshopModerationPackageRecordIdSchema,
  workshopPackageModerationHttpResponseSchemaV1,
  workshopPackageModerationMutationSchemaV1,
  type WorkshopPackageModerationHttpMutationV1,
} from '@/modules/moderation/domain';
import type {
  WorkshopModerationRequestService,
} from '@/modules/moderation/server';
import {
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import type {
  WorkshopBrowserMutationGuardResult,
} from '@/app/workshop/api/_lib/browser-mutation';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';

import {
  WORKSHOP_MODERATION_HTTP_SCHEMA_VERSION,
  WORKSHOP_MODERATION_NO_STORE_HEADERS,
  mapWorkshopModerationHttpError,
  workshopModerationHttpError,
} from './http';

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

const packageParametersSchema = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
});

export type WorkshopModerationHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopModerationRequestService;
  evaluateMutationRequest: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => WorkshopBrowserMutationGuardResult;
  refreshPublicPackageCache?: (
    mutation: WorkshopPackageModerationHttpMutationV1,
  ) => void | Promise<void>;
  environment: WorkshopEnvironment;
}>;

async function readParameters(
  params: Promise<DynamicParameters>,
): Promise<z.infer<typeof packageParametersSchema> | null> {
  try {
    const parsed = packageParametersSchema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function isWorkshopEnabled(environment: WorkshopEnvironment): boolean {
  return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
}

export function createWorkshopModerationHttpHandlers(
  dependencies: WorkshopModerationHandlerDependencies,
) {
  function disabled(): Response | null {
    return isWorkshopEnabled(dependencies.environment)
      ? null
      : workshopModerationHttpError('NOT_FOUND');
  }

  function assertMutationBoundary(request: Request): Response | null {
    const result = dependencies.evaluateMutationRequest(
      request,
      dependencies.environment,
    );
    if (result.ok) return null;
    return workshopModerationHttpError(
      result.reason === 'CONFIGURATION_INVALID' ? 'SERVICE_UNAVAILABLE' : 'NOT_FOUND',
    );
  }

  async function softDeletePackage(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params);
    if (!parameters) return workshopModerationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const body = await parseWorkshopJson(
      request,
      softDeleteWorkshopPackageCommandSchemaV1,
    );
    if (!body.ok) return workshopModerationHttpError(body.code, body.status);
    if (body.value.data.packageRecordId !== parameters.packageRecordId) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }

    try {
      const result = projectWorkshopPackageModerationHttpMutation(
        workshopPackageModerationMutationSchemaV1.parse(
        await dependencies.getRequestService().softDeletePackage(
          request,
          body.value,
          dependencies.environment,
        ),
        ),
      );
      if (result.changed) await dependencies.refreshPublicPackageCache?.(result);
      return workshopBrowserJsonResponse(workshopPackageModerationHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_MODERATION_HTTP_SCHEMA_VERSION,
        data: result,
      }, { headers: WORKSHOP_MODERATION_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopModerationHttpError(error);
    }
  }

  async function restorePackage(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params);
    if (!parameters) return workshopModerationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const body = await parseWorkshopJson(
      request,
      restoreWorkshopPackageCommandSchemaV1,
    );
    if (!body.ok) return workshopModerationHttpError(body.code, body.status);
    if (body.value.data.packageRecordId !== parameters.packageRecordId) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }

    try {
      const result = projectWorkshopPackageModerationHttpMutation(
        workshopPackageModerationMutationSchemaV1.parse(
        await dependencies.getRequestService().restorePackage(
          request,
          body.value,
          dependencies.environment,
        ),
        ),
      );
      if (result.changed) await dependencies.refreshPublicPackageCache?.(result);
      return workshopBrowserJsonResponse(workshopPackageModerationHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_MODERATION_HTTP_SCHEMA_VERSION,
        data: result,
      }, { headers: WORKSHOP_MODERATION_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopModerationHttpError(error);
    }
  }

  return Object.freeze({ softDeletePackage, restorePackage });
}
