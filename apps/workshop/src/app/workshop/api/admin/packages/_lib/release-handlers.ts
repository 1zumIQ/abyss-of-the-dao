import 'server-only';

import { z } from 'zod';

import {
  listWorkshopPackageReleaseGovernanceQuerySchemaV1,
  projectWorkshopPackageReleaseModerationHttpMutation,
  restoreWorkshopPackageReleaseCommandSchemaV1,
  workshopModerationPackageRecordIdSchema,
  workshopModerationReleaseIdSchema,
  workshopPackageReleaseGovernanceCursorSchemaV1,
  workshopPackageReleaseGovernanceResponseCodec,
  workshopPackageReleaseModerationHttpResponseCodec,
  workshopPackageReleaseModerationMutationSchemaV1,
  WorkshopPackageReleaseGovernanceSchemaVersion,
  yankWorkshopPackageReleaseCommandSchemaV1,
} from '@/modules/moderation/domain';
import type {
  WorkshopPackageReleaseModerationRequestService,
  WorkshopPackageReleaseReadRequestService,
} from '@/modules/moderation/server/release-request-service';
import {
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import type {
  WorkshopBrowserMutationGuardResult,
} from '@/app/workshop/api/_lib/browser-mutation';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import {
  createWorkshopPackageReleaseModerationRuntime,
  createWorkshopPackageReleaseReadRuntime,
} from '@/modules/moderation/server/release-runtime';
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

const releaseParametersSchema = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
  releaseId: workshopModerationReleaseIdSchema,
});
const packageParametersSchema = releaseParametersSchema.pick({ packageRecordId: true });
const LIMIT_PATTERN = /^(?:[1-9]|[1-4]\d|50)$/u;

export type WorkshopPackageReleaseHandlerDependencies = Readonly<{
  getModerationRequestService: () => WorkshopPackageReleaseModerationRequestService;
  getReadRequestService: () => WorkshopPackageReleaseReadRequestService;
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
): Promise<z.infer<typeof releaseParametersSchema> | null> {
  try {
    const parsed = releaseParametersSchema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function readPackageParameters(
  params: Promise<DynamicParameters>,
): Promise<z.infer<typeof packageParametersSchema> | null> {
  try {
    const parsed = packageParametersSchema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function uniqueQueryValues(request: Request): ReadonlyMap<string, string> | null {
  const values = new Map<string, string>();
  for (const [key, value] of new URL(request.url).searchParams) {
    if (values.has(key)) return null;
    values.set(key, value);
  }
  return values;
}

export function parseWorkshopPackageReleaseGovernanceQuery(request: Request) {
  let values: ReadonlyMap<string, string> | null;
  try {
    values = uniqueQueryValues(request);
  } catch {
    return null;
  }
  if (!values) return null;
  const allowed = new Set([
    'schemaVersion',
    'cursorPublishedAt',
    'cursorReleaseId',
    'limit',
  ]);
  if ([...values.keys()].some((key) => !allowed.has(key))) return null;
  const schemaVersion = values.get('schemaVersion');
  if (
    schemaVersion !== undefined
    && schemaVersion !== String(WorkshopPackageReleaseGovernanceSchemaVersion)
  ) {
    return null;
  }
  const hasCursorTime = values.has('cursorPublishedAt');
  const hasCursorId = values.has('cursorReleaseId');
  if (hasCursorTime !== hasCursorId) return null;
  const cursor = hasCursorTime
    ? workshopPackageReleaseGovernanceCursorSchemaV1.safeParse({
        publishedAt: values.get('cursorPublishedAt'),
        releaseId: values.get('cursorReleaseId'),
      })
    : null;
  if (cursor && !cursor.success) return null;
  const limit = values.get('limit');
  if (limit !== undefined && !LIMIT_PATTERN.test(limit)) return null;
  const parsed = listWorkshopPackageReleaseGovernanceQuerySchemaV1.safeParse({
    ...(cursor ? { cursor: cursor.data } : {}),
    ...(limit === undefined ? {} : { limit: Number(limit) }),
  });
  return parsed.success ? parsed.data : null;
}

export function createWorkshopPackageReleaseHttpHandlers(
  dependencies: WorkshopPackageReleaseHandlerDependencies,
) {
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

  async function unavailable(
    request: Request,
    operation: string,
  ): Promise<Response | null> {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopModerationHttpError('NOT_FOUND');
    }
    const unauthenticated = await assertPrimarySession(request, operation);
    if (unauthenticated) return unauthenticated;
    const boundary = dependencies.evaluateMutationRequest(
      request,
      dependencies.environment,
    );
    if (boundary.ok) return null;
    return workshopModerationHttpError(
      boundary.reason === 'CONFIGURATION_INVALID'
        ? 'SERVICE_UNAVAILABLE'
        : 'NOT_FOUND',
    );
  }

  async function yankRelease(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const denied = await unavailable(request, 'yank_release');
    if (denied) return denied;
    const parameters = await readParameters(params);
    if (!parameters) return workshopModerationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(
      request,
      yankWorkshopPackageReleaseCommandSchemaV1,
    );
    if (!body.ok) return workshopModerationHttpError(body.code, body.status);
    if (
      body.value.data.packageRecordId !== parameters.packageRecordId
      || body.value.data.releaseId !== parameters.releaseId
    ) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }

    try {
      const result = projectWorkshopPackageReleaseModerationHttpMutation(
        workshopPackageReleaseModerationMutationSchemaV1.parse(
          await dependencies.getModerationRequestService().yankRelease(
            request,
            body.value,
            dependencies.environment,
          ),
        ),
      );
      return workshopBrowserJsonResponse(
        workshopPackageReleaseModerationHttpResponseCodec.currentSchema,
        workshopPackageReleaseModerationHttpResponseCodec.encode(result),
        { headers: WORKSHOP_MODERATION_NO_STORE_HEADERS },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'moderation', 'yank_release', projectWorkshopModerationHttpError, request);
    }
  }

  async function restoreRelease(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const denied = await unavailable(request, 'restore_release');
    if (denied) return denied;
    const parameters = await readParameters(params);
    if (!parameters) return workshopModerationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(
      request,
      restoreWorkshopPackageReleaseCommandSchemaV1,
    );
    if (!body.ok) return workshopModerationHttpError(body.code, body.status);
    if (
      body.value.data.packageRecordId !== parameters.packageRecordId
      || body.value.data.releaseId !== parameters.releaseId
    ) {
      return workshopModerationHttpError('INVALID_REQUEST');
    }

    try {
      const result = projectWorkshopPackageReleaseModerationHttpMutation(
        workshopPackageReleaseModerationMutationSchemaV1.parse(
          await dependencies.getModerationRequestService().restoreRelease(
            request,
            body.value,
            dependencies.environment,
          ),
        ),
      );
      return workshopBrowserJsonResponse(
        workshopPackageReleaseModerationHttpResponseCodec.currentSchema,
        workshopPackageReleaseModerationHttpResponseCodec.encode(result),
        { headers: WORKSHOP_MODERATION_NO_STORE_HEADERS },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'moderation', 'restore_release', projectWorkshopModerationHttpError, request);
    }
  }

  async function readPackageReleases(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopModerationHttpError('NOT_FOUND');
    }
    const unauthenticated = await assertPrimarySession(request, 'read_package_releases');
    if (unauthenticated) return unauthenticated;
    const parameters = await readPackageParameters(params);
    if (!parameters) return workshopModerationHttpError('NOT_FOUND');
    const query = parseWorkshopPackageReleaseGovernanceQuery(request);
    if (!query) return workshopModerationHttpError('INVALID_REQUEST');
    try {
      const model = await dependencies.getReadRequestService()
        .readPackageReleases(
          request,
          parameters.packageRecordId,
          query,
          dependencies.environment,
        );
      if (model === null) return workshopModerationHttpError('NOT_FOUND');
      return workshopBrowserJsonResponse(
        workshopPackageReleaseGovernanceResponseCodec.currentSchema,
        workshopPackageReleaseGovernanceResponseCodec.encode(model),
        { headers: WORKSHOP_MODERATION_NO_STORE_HEADERS },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'moderation', 'read_package_releases', projectWorkshopModerationHttpError, request);
    }
  }

  return Object.freeze({ readPackageReleases, restoreRelease, yankRelease });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let moderationService:
  ReturnType<typeof createWorkshopPackageReleaseModerationRuntime> | undefined;
let readService:
  ReturnType<typeof createWorkshopPackageReleaseReadRuntime> | undefined;

export const workshopPackageReleaseHttpHandlers =
  createWorkshopPackageReleaseHttpHandlers({
    getModerationRequestService: () => (
      moderationService ??= createWorkshopPackageReleaseModerationRuntime(
        requestIdentity,
      )
    ),
    getReadRequestService: () => (
      readService ??= createWorkshopPackageReleaseReadRuntime(requestIdentity)
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    evaluateMutationRequest: evaluateWorkshopBrowserMutation,
    environment: process.env,
  });
