import 'server-only';

import {
  listWorkshopPackageGovernanceQuerySchemaV1,
  WorkshopPackageGovernanceSchemaVersion,
  workshopPackageGovernanceCursorSchemaV1,
  workshopPackageGovernanceResponseCodec,
} from '@/modules/moderation/domain';
import type {
  WorkshopPackageGovernanceRequestService,
} from '@/modules/moderation/server/governance-request-service';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import {
  createWorkshopPackageGovernanceRuntime,
} from '@/modules/moderation/server/governance-runtime';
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

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopPackageGovernanceHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopPackageGovernanceRequestService;
  requirePrimarySession: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => Promise<void>;
  environment: WorkshopEnvironment;
}>;

const LIMIT_PATTERN = /^(?:[1-9]|[1-9]\d|100)$/u;

function uniqueQueryValues(request: Request): ReadonlyMap<string, string> | null {
  const values = new Map<string, string>();
  for (const [key, value] of new URL(request.url).searchParams) {
    if (values.has(key)) return null;
    values.set(key, value);
  }
  return values;
}

export function parseWorkshopPackageGovernanceQuery(request: Request) {
  let values: ReadonlyMap<string, string> | null;
  try {
    values = uniqueQueryValues(request);
  } catch {
    return null;
  }
  if (!values) return null;
  const allowed = new Set([
    'schemaVersion',
    'packageType',
    'deletion',
    'cursorFirstPublishedAt',
    'cursorPackageId',
    'limit',
  ]);
  if ([...values.keys()].some((key) => !allowed.has(key))) return null;
  const schemaVersion = values.get('schemaVersion');
  if (
    schemaVersion !== undefined
    && schemaVersion !== '1'
    && schemaVersion !== String(WorkshopPackageGovernanceSchemaVersion)
  ) return null;

  const hasCursorTime = values.has('cursorFirstPublishedAt');
  const hasCursorId = values.has('cursorPackageId');
  if (hasCursorTime !== hasCursorId) return null;
  const cursor = hasCursorTime
    ? workshopPackageGovernanceCursorSchemaV1.safeParse({
        firstPublishedAt: values.get('cursorFirstPublishedAt'),
        packageId: values.get('cursorPackageId'),
      })
    : null;
  if (cursor && !cursor.success) return null;

  const limit = values.get('limit');
  if (limit !== undefined && !LIMIT_PATTERN.test(limit)) return null;
  const parsed = listWorkshopPackageGovernanceQuerySchemaV1.safeParse({
    ...(values.has('packageType') ? { packageType: values.get('packageType') } : {}),
    ...(values.has('deletion') ? { deletion: values.get('deletion') } : {}),
    ...(cursor ? { cursor: cursor.data } : {}),
    ...(limit === undefined ? {} : { limit: Number(limit) }),
  });
  return parsed.success ? parsed.data : null;
}

export function createWorkshopPackageGovernanceHttpHandlers(
  dependencies: WorkshopPackageGovernanceHandlerDependencies,
) {
  return Object.freeze({
    async listPublishedPackages(request: Request): Promise<Response> {
      if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
        return workshopModerationHttpError('NOT_FOUND');
      }
      try {
        await dependencies.requirePrimarySession(
          request,
          dependencies.environment,
        );
      } catch (error) {
        return mapAndReportWorkshopHttpFailure(
          error,
          'moderation',
          'list_published_packages',
          projectWorkshopModerationHttpError,
          request,
        );
      }
      const query = parseWorkshopPackageGovernanceQuery(request);
      if (!query) return workshopModerationHttpError('INVALID_REQUEST');
      try {
        const model = await dependencies.getRequestService().listPublishedPackages(
          request,
          query,
          dependencies.environment,
        );
        return workshopBrowserJsonResponse(
          workshopPackageGovernanceResponseCodec.currentSchema,
          workshopPackageGovernanceResponseCodec.encode(model),
          { headers: WORKSHOP_MODERATION_NO_STORE_HEADERS },
        );
      } catch (error) {
        return mapAndReportWorkshopHttpFailure(
          error,
          'moderation',
          'list_published_packages',
          projectWorkshopModerationHttpError,
          request,
        );
      }
    },
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: ReturnType<typeof createWorkshopPackageGovernanceRuntime> | undefined;

export const workshopPackageGovernanceHttpHandlers =
  createWorkshopPackageGovernanceHttpHandlers({
    getRequestService: () => (
      requestService ??= createWorkshopPackageGovernanceRuntime(requestIdentity)
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    environment: process.env,
  });
