import 'server-only';

import {
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  grantWorkshopPublisherRoleCommandSchemaV1,
  listWorkshopAdminHistoryQuerySchemaV1,
  listWorkshopPublisherReleasesQuerySchemaV1,
  listWorkshopPublishersQuerySchemaV1,
  revokeWorkshopPublisherRoleCommandSchemaV1,
  setWorkshopPublisherStatusCommandSchemaV1,
  workshopAdminHistoryCursorSchemaV1,
  workshopPublisherAdminMutationResponseSchemaV1,
  workshopPublisherDetailResponseSchemaV1,
  workshopPublisherListResponseSchemaV1,
  workshopPublisherPunishmentHistoryResponseSchemaV1,
  workshopPublisherReleaseHistoryCursorSchemaV1,
  workshopPublisherReleaseHistoryResponseSchemaV1,
  workshopPublisherRoleHistoryResponseSchemaV1,
  workshopRoleSchema,
} from '@/modules/identity/domain';
import type {
  WorkshopPublisherAdministrationRequestService,
} from '@/modules/identity/server/publisher-administration-request-service';
import { publisherIdSchema } from '@/modules/content/domain';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import {
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import type {
  WorkshopBrowserMutationGuardResult,
} from '@/app/workshop/api/_lib/browser-mutation';
import { z } from 'zod';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import {
  createWorkshopPublisherAdministrationRuntime,
} from '@/modules/identity/server/publisher-administration-runtime';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  WORKSHOP_PUBLISHER_ADMIN_NO_STORE_HEADERS,
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from './http';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type DynamicParameters = Readonly<Record<string, string>>;

const publisherParametersSchema = z.object({
  publisherId: publisherIdSchema,
});
const publisherRoleParametersSchema = z.object({
  publisherId: publisherIdSchema,
  role: workshopRoleSchema,
});
const publisherRoleMutationCommandSchemaV1 = z.union([
  grantWorkshopPublisherRoleCommandSchemaV1,
  revokeWorkshopPublisherRoleCommandSchemaV1,
]);

export type WorkshopAdminBrowserMutationBoundary = Readonly<{
  evaluate: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => WorkshopBrowserMutationGuardResult;
}>;

export type WorkshopPublisherAdminHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopPublisherAdministrationRequestService;
  requirePrimarySession: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => Promise<void>;
  mutationBoundary: WorkshopAdminBrowserMutationBoundary;
  environment: WorkshopEnvironment;
}>;

function isWorkshopEnabled(environment: WorkshopEnvironment): boolean {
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

function uniqueQueryValues(request: Request): ReadonlyMap<string, string> | null {
  const values = new Map<string, string>();
  for (const [key, value] of new URL(request.url).searchParams) {
    if (values.has(key)) return null;
    values.set(key, value);
  }
  return values;
}

function parsePositiveInteger(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^[1-9][0-9]*$/u.test(value)) return Number.NaN;
  return Number(value);
}

function parsePublisherListQuery(request: Request) {
  const values = uniqueQueryValues(request);
  if (!values) return null;
  const allowed = new Set(['status', 'role', 'cursor', 'limit']);
  if ([...values.keys()].some((key) => !allowed.has(key))) return null;
  const parsed = listWorkshopPublishersQuerySchemaV1.safeParse({
    ...(values.has('status') ? { status: values.get('status') } : {}),
    ...(values.has('role') ? { role: values.get('role') } : {}),
    ...(values.has('cursor') ? { cursor: values.get('cursor') } : {}),
    ...(values.has('limit') ? { limit: parsePositiveInteger(values.get('limit')) } : {}),
  });
  return parsed.success ? parsed.data : null;
}

function parseHistoryQuery(request: Request) {
  const values = uniqueQueryValues(request);
  if (!values) return null;
  const allowed = new Set(['cursorOccurredAt', 'cursorEventId', 'limit']);
  if ([...values.keys()].some((key) => !allowed.has(key))) return null;
  const hasOccurredAt = values.has('cursorOccurredAt');
  const hasEventId = values.has('cursorEventId');
  if (hasOccurredAt !== hasEventId) return null;
  const cursor = hasOccurredAt
    ? workshopAdminHistoryCursorSchemaV1.safeParse({
        occurredAt: values.get('cursorOccurredAt'),
        eventId: values.get('cursorEventId'),
      })
    : null;
  if (cursor && !cursor.success) return null;
  const parsed = listWorkshopAdminHistoryQuerySchemaV1.safeParse({
    ...(cursor ? { cursor: cursor.data } : {}),
    ...(values.has('limit') ? { limit: parsePositiveInteger(values.get('limit')) } : {}),
  });
  return parsed.success ? parsed.data : null;
}

function parseReleaseHistoryQuery(request: Request) {
  const values = uniqueQueryValues(request);
  if (!values) return null;
  const allowed = new Set([
    'cursorPublishedAt',
    'cursorPackageId',
    'cursorVersion',
    'limit',
  ]);
  if ([...values.keys()].some((key) => !allowed.has(key))) return null;
  const cursorKeys = [
    'cursorPublishedAt',
    'cursorPackageId',
    'cursorVersion',
  ] as const;
  const cursorValueCount = cursorKeys.filter((key) => values.has(key)).length;
  if (cursorValueCount !== 0 && cursorValueCount !== cursorKeys.length) return null;
  const cursor = cursorValueCount === cursorKeys.length
    ? workshopPublisherReleaseHistoryCursorSchemaV1.safeParse({
        publishedAt: values.get('cursorPublishedAt'),
        packageId: values.get('cursorPackageId'),
        version: values.get('cursorVersion'),
      })
    : null;
  if (cursor && !cursor.success) return null;
  const parsed = listWorkshopPublisherReleasesQuerySchemaV1.safeParse({
    ...(cursor ? { cursor: cursor.data } : {}),
    ...(values.has('limit') ? { limit: parsePositiveInteger(values.get('limit')) } : {}),
  });
  return parsed.success ? parsed.data : null;
}

export function createWorkshopPublisherAdminHttpHandlers(
  dependencies: WorkshopPublisherAdminHandlerDependencies,
) {
  function disabled(): Response | null {
    return isWorkshopEnabled(dependencies.environment)
      ? null
      : workshopPublisherAdminHttpError('NOT_FOUND');
  }

  function assertMutationBoundary(request: Request, operation: string): Response | null {
    try {
      const result = dependencies.mutationBoundary.evaluate(
        request,
        dependencies.environment,
      );
      if (result.ok) return null;
      return workshopPublisherAdminHttpError(
        result.reason === 'CONFIGURATION_INVALID' ? 'SERVICE_UNAVAILABLE' : 'NOT_FOUND',
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'administration',
        operation,
        () => ({
          response: workshopPublisherAdminHttpError('SERVICE_UNAVAILABLE'),
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
        }),
        request,
      );
    }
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
        'administration',
        operation,
        projectWorkshopPublisherAdminHttpError,
        request,
      );
    }
  }

  async function listPublishers(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request, 'list_publishers');
    if (unauthenticated) return unauthenticated;
    const query = parsePublisherListQuery(request);
    if (!query) return workshopPublisherAdminHttpError('INVALID_REQUEST');
    try {
      const model = await dependencies.getRequestService().listPublishers(
        request,
        query,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopPublisherListResponseSchemaV1, {
        schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
        data: model,
      }, { headers: WORKSHOP_PUBLISHER_ADMIN_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'administration', 'list_publishers', projectWorkshopPublisherAdminHttpError, request);
    }
  }

  async function getPublisher(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request, 'get_publisher');
    if (unauthenticated) return unauthenticated;
    const parameters = await readParameters(params, publisherParametersSchema);
    if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopPublisherAdminHttpError('INVALID_REQUEST');
    }
    try {
      const model = await dependencies.getRequestService().getPublisher(
        request,
        parameters.publisherId,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopPublisherDetailResponseSchemaV1, {
        schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
        data: model,
      }, { headers: WORKSHOP_PUBLISHER_ADMIN_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'administration', 'get_publisher', projectWorkshopPublisherAdminHttpError, request);
    }
  }

  async function listPunishments(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request, 'list_punishments');
    if (unauthenticated) return unauthenticated;
    const parameters = await readParameters(params, publisherParametersSchema);
    if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
    const query = parseHistoryQuery(request);
    if (!query) return workshopPublisherAdminHttpError('INVALID_REQUEST');
    try {
      const model = await dependencies.getRequestService().listPunishments(
        request,
        parameters.publisherId,
        query,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopPublisherPunishmentHistoryResponseSchemaV1, {
        schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
        data: model,
      }, { headers: WORKSHOP_PUBLISHER_ADMIN_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'administration', 'list_punishments', projectWorkshopPublisherAdminHttpError, request);
    }
  }

  async function listReleases(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request, 'list_releases');
    if (unauthenticated) return unauthenticated;
    const parameters = await readParameters(params, publisherParametersSchema);
    if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
    const query = parseReleaseHistoryQuery(request);
    if (!query) return workshopPublisherAdminHttpError('INVALID_REQUEST');
    try {
      const model = await dependencies.getRequestService().listReleases(
        request,
        parameters.publisherId,
        query,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopPublisherReleaseHistoryResponseSchemaV1, {
        schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
        data: model,
      }, { headers: WORKSHOP_PUBLISHER_ADMIN_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'administration', 'list_releases', projectWorkshopPublisherAdminHttpError, request);
    }
  }

  async function listRoleHistory(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request, 'list_role_history');
    if (unauthenticated) return unauthenticated;
    const parameters = await readParameters(params, publisherParametersSchema);
    if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
    const query = parseHistoryQuery(request);
    if (!query) return workshopPublisherAdminHttpError('INVALID_REQUEST');
    try {
      const model = await dependencies.getRequestService().listRoleHistory(
        request,
        parameters.publisherId,
        query,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopPublisherRoleHistoryResponseSchemaV1, {
        schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
        data: model,
      }, { headers: WORKSHOP_PUBLISHER_ADMIN_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'administration', 'list_role_history', projectWorkshopPublisherAdminHttpError, request);
    }
  }

  async function setStatus(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request, 'set_publisher_status');
    if (unauthenticated) return unauthenticated;
    const denied = assertMutationBoundary(request, 'set_publisher_status');
    if (denied) return denied;
    const parameters = await readParameters(params, publisherParametersSchema);
    if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopPublisherAdminHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(
      request,
      setWorkshopPublisherStatusCommandSchemaV1,
    );
    if (!body.ok) return workshopPublisherAdminHttpError(body.code, body.status);
    if (body.value.data.publisherId !== parameters.publisherId) {
      return workshopPublisherAdminHttpError('INVALID_REQUEST');
    }
    try {
      const result = await dependencies.getRequestService().setStatus(
        request,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopPublisherAdminMutationResponseSchemaV1, {
        schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
        data: result,
      }, { headers: WORKSHOP_PUBLISHER_ADMIN_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'administration', 'set_publisher_status', projectWorkshopPublisherAdminHttpError, request);
    }
  }

  async function mutateRole(
    request: Request,
    params: Promise<DynamicParameters>,
    action: 'grant' | 'revoke',
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const operation = action === 'grant' ? 'grant_publisher_role' : 'revoke_publisher_role';
    const unauthenticated = await assertPrimarySession(request, operation);
    if (unauthenticated) return unauthenticated;
    const denied = assertMutationBoundary(request, operation);
    if (denied) return denied;
    const parameters = await readParameters(params, publisherRoleParametersSchema);
    if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopPublisherAdminHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(
      request,
      publisherRoleMutationCommandSchemaV1,
    );
    if (!body.ok) return workshopPublisherAdminHttpError(body.code, body.status);
    if (
      body.value.data.publisherId !== parameters.publisherId
      || body.value.data.role !== parameters.role
      || body.value.data.action !== action
    ) {
      return workshopPublisherAdminHttpError('INVALID_REQUEST');
    }
    try {
      const result = body.value.data.action === 'grant'
        ? await dependencies.getRequestService().grantRole(
            request,
            grantWorkshopPublisherRoleCommandSchemaV1.parse(body.value),
            dependencies.environment,
          )
        : await dependencies.getRequestService().revokeRole(
            request,
            revokeWorkshopPublisherRoleCommandSchemaV1.parse(body.value),
            dependencies.environment,
          );
      return workshopBrowserJsonResponse(workshopPublisherAdminMutationResponseSchemaV1, {
        schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
        data: result,
      }, { headers: WORKSHOP_PUBLISHER_ADMIN_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'administration',
        operation,
        projectWorkshopPublisherAdminHttpError,
        request,
      );
    }
  }

  return Object.freeze({
    listPublishers,
    getPublisher,
    listPunishments,
    listReleases,
    listRoleHistory,
    setStatus,
    grantRole: (request: Request, params: Promise<DynamicParameters>) => (
      mutateRole(request, params, 'grant')
    ),
    revokeRole: (request: Request, params: Promise<DynamicParameters>) => (
      mutateRole(request, params, 'revoke')
    ),
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService:
  ReturnType<typeof createWorkshopPublisherAdministrationRuntime> | undefined;

export const workshopPublisherAdminHttpHandlers =
  createWorkshopPublisherAdminHttpHandlers({
    getRequestService: () => (
      requestService ??= createWorkshopPublisherAdministrationRuntime(
        requestIdentity,
      )
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    mutationBoundary: { evaluate: evaluateWorkshopBrowserMutation },
    environment: process.env,
  });
