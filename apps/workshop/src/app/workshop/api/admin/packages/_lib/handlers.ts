import 'server-only';

import {
  projectWorkshopPackageModerationHttpMutation,
  restoreWorkshopPackageCommandInputSchema,
  softDeleteWorkshopPackageCommandInputSchema,
  workshopModerationPackageRecordIdSchema,
  workshopPackageModerationHttpResponseCodec,
  workshopPackageModerationMutationSchemaV2,
} from '@/modules/moderation/domain';
import type {
  WorkshopModerationRequestService,
} from '@/modules/moderation/server/request-service';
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
  requirePrimarySession: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => Promise<void>;
  evaluateMutationRequest: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => WorkshopBrowserMutationGuardResult;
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

  async function assertPrimarySession(request: Request): Promise<Response | null> {
    try {
      await dependencies.requirePrimarySession(
        request,
        dependencies.environment,
      );
      return null;
    } catch (error) {
      return mapWorkshopModerationHttpError(error);
    }
  }

  async function softDeletePackage(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request);
    if (unauthenticated) return unauthenticated;
    const parameters = await readParameters(params);
    if (!parameters) return workshopModerationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const body = await parseWorkshopJson(
      request,
      softDeleteWorkshopPackageCommandInputSchema,
    );
    if (!body.ok) return workshopModerationHttpError(body.code, body.status);
    if (body.value.data.packageRecordId !== parameters.packageRecordId) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }

    try {
      const result = projectWorkshopPackageModerationHttpMutation(
        workshopPackageModerationMutationSchemaV2.parse(
          await dependencies.getRequestService().softDeletePackage(
            request,
            body.value,
            dependencies.environment,
          ),
        ),
      );
      return workshopBrowserJsonResponse(
        workshopPackageModerationHttpResponseCodec.currentSchema,
        workshopPackageModerationHttpResponseCodec.encode(result),
        { headers: WORKSHOP_MODERATION_NO_STORE_HEADERS },
      );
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
    const unauthenticated = await assertPrimarySession(request);
    if (unauthenticated) return unauthenticated;
    const parameters = await readParameters(params);
    if (!parameters) return workshopModerationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const body = await parseWorkshopJson(
      request,
      restoreWorkshopPackageCommandInputSchema,
    );
    if (!body.ok) return workshopModerationHttpError(body.code, body.status);
    if (body.value.data.packageRecordId !== parameters.packageRecordId) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }

    try {
      const result = projectWorkshopPackageModerationHttpMutation(
        workshopPackageModerationMutationSchemaV2.parse(
          await dependencies.getRequestService().restorePackage(
            request,
            body.value,
            dependencies.environment,
          ),
        ),
      );
      return workshopBrowserJsonResponse(
        workshopPackageModerationHttpResponseCodec.currentSchema,
        workshopPackageModerationHttpResponseCodec.encode(result),
        { headers: WORKSHOP_MODERATION_NO_STORE_HEADERS },
      );
    } catch (error) {
      return mapWorkshopModerationHttpError(error);
    }
  }

  return Object.freeze({ softDeletePackage, restorePackage });
}
