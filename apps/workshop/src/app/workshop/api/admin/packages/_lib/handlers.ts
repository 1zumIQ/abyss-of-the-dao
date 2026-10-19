import 'server-only';

import {
  projectWorkshopPackageModerationHttpMutation,
  restoreWorkshopPackageCommandSchemaV1,
  softDeleteWorkshopPackageCommandSchemaV1,
  workshopModerationPackageRecordIdSchema,
  workshopPackageModerationHttpResponseCodec,
  workshopPackageModerationMutationSchemaV1,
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
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import {
  createWorkshopModerationRuntime,
} from '@/modules/moderation/server/runtime';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  WORKSHOP_MODERATION_NO_STORE_HEADERS,
  projectWorkshopModerationHttpError,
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

  async function assertPrimarySession(
    request: Request,
    operation: string,
  ): Promise<Response | null> {
    try {
      await dependencies.requirePrimarySession(
        request,
        dependencies.environment,
      );
      return null;
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'moderation',
        operation,
        projectWorkshopModerationHttpError,
        request,
      );
    }
  }

  async function softDeletePackage(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request, 'soft_delete_package');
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
      return workshopBrowserJsonResponse(
        workshopPackageModerationHttpResponseCodec.currentSchema,
        workshopPackageModerationHttpResponseCodec.encode(result),
        { headers: WORKSHOP_MODERATION_NO_STORE_HEADERS },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'moderation', 'soft_delete_package', projectWorkshopModerationHttpError, request);
    }
  }

  async function restorePackage(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request, 'restore_package');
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
      return workshopBrowserJsonResponse(
        workshopPackageModerationHttpResponseCodec.currentSchema,
        workshopPackageModerationHttpResponseCodec.encode(result),
        { headers: WORKSHOP_MODERATION_NO_STORE_HEADERS },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'moderation', 'restore_package', projectWorkshopModerationHttpError, request);
    }
  }

  return Object.freeze({ softDeletePackage, restorePackage });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: ReturnType<typeof createWorkshopModerationRuntime> | undefined;

export const workshopModerationHttpHandlers = createWorkshopModerationHttpHandlers({
  getRequestService: () => (
    requestService ??= createWorkshopModerationRuntime(requestIdentity)
  ),
  requirePrimarySession: requirePrimaryAdministrationSession,
  evaluateMutationRequest: evaluateWorkshopBrowserMutation,
  environment: process.env,
});
