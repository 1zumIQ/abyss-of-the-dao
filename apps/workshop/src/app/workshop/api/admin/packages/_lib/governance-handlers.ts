import 'server-only';

import {
  listWorkshopPackageGovernanceQuerySchemaV1,
  WorkshopPackageGovernanceSchemaVersion,
  workshopPackageGovernanceCursorSchemaV1,
  workshopPackageGovernanceResponseCodec,
} from '@/modules/moderation/domain';
import {
  createWorkshopPackageGovernanceRuntime,
  type WorkshopPackageGovernanceRequestService,
} from '@/modules/moderation/server/package-governance';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  openWorkshopModerationRequest,
  readWorkshopModerationQuery,
  reportWorkshopModerationFailure,
  workshopModerationHttpError,
  workshopModerationJsonResponse,
  type WorkshopModerationGateDependencies,
} from './http';

export type WorkshopPackageGovernanceHandlerDependencies =
  WorkshopModerationGateDependencies & Readonly<{
    getRequestService: () => WorkshopPackageGovernanceRequestService;
  }>;

const LIMIT_PATTERN = /^(?:[1-9]|[1-9]\d|100)$/u;
const QUERY_KEYS: ReadonlySet<string> = new Set([
  'schemaVersion',
  'packageType',
  'deletion',
  'cursorFirstPublishedAt',
  'cursorPackageId',
  'limit',
]);

export function parseWorkshopPackageGovernanceQuery(request: Request) {
  const values = readWorkshopModerationQuery(request, QUERY_KEYS);
  if (!values) return null;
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
      const closed = await openWorkshopModerationRequest(
        dependencies,
        request,
        'list_published_packages',
      );
      if (closed) return closed;
      const query = parseWorkshopPackageGovernanceQuery(request);
      if (!query) return workshopModerationHttpError('INVALID_REQUEST');
      try {
        return workshopModerationJsonResponse(
          workshopPackageGovernanceResponseCodec,
          await dependencies.getRequestService().listPublishedPackages(
            request,
            query,
            dependencies.environment,
          ),
        );
      } catch (error) {
        return reportWorkshopModerationFailure(error, 'list_published_packages', request);
      }
    },
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: WorkshopPackageGovernanceRequestService | undefined;

export const workshopPackageGovernanceHttpHandlers =
  createWorkshopPackageGovernanceHttpHandlers({
    getRequestService: () => (
      requestService ??= createWorkshopPackageGovernanceRuntime(requestIdentity)
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    environment: process.env,
  });
