import 'server-only';

import { z } from 'zod';

import {
  listWorkshopPackageReleaseGovernanceQuerySchemaV1,
  workshopModerationPackageRecordIdSchema,
  workshopPackageReleaseGovernanceCursorSchemaV1,
  workshopPackageReleaseGovernanceResponseCodec,
  WorkshopPackageReleaseGovernanceSchemaVersion,
} from '@/modules/moderation/domain';
import {
  createWorkshopPackageReleaseReadRuntime,
  type WorkshopPackageReleaseReadRequestService,
} from '@/modules/moderation/server/release-governance';
import { readWorkshopRouteParameters } from '@/app/workshop/api/_lib/http';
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

type DynamicParameters = Readonly<Record<string, string>>;

const packageParametersSchema = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
});
const LIMIT_PATTERN = /^(?:[1-9]|[1-4]\d|50)$/u;
const QUERY_KEYS: ReadonlySet<string> = new Set([
  'schemaVersion',
  'cursorPublishedAt',
  'cursorReleaseId',
  'limit',
]);

export type WorkshopPackageReleaseGovernanceHandlerDependencies =
  WorkshopModerationGateDependencies & Readonly<{
    getRequestService: () => WorkshopPackageReleaseReadRequestService;
  }>;

export function parseWorkshopPackageReleaseGovernanceQuery(request: Request) {
  const values = readWorkshopModerationQuery(request, QUERY_KEYS);
  if (!values) return null;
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

export function createWorkshopPackageReleaseGovernanceHttpHandlers(
  dependencies: WorkshopPackageReleaseGovernanceHandlerDependencies,
) {
  return Object.freeze({
    async readPackageReleases(
      request: Request,
      params: Promise<DynamicParameters>,
    ): Promise<Response> {
      const closed = await openWorkshopModerationRequest(
        dependencies,
        request,
        'read_package_releases',
      );
      if (closed) return closed;
      const parameters = await readWorkshopRouteParameters(params, packageParametersSchema);
      if (!parameters) return workshopModerationHttpError('NOT_FOUND');
      const query = parseWorkshopPackageReleaseGovernanceQuery(request);
      if (!query) return workshopModerationHttpError('INVALID_REQUEST');
      try {
        const model = await dependencies.getRequestService().readPackageReleases(
          request,
          parameters.packageRecordId,
          query,
          dependencies.environment,
        );
        if (model === null) return workshopModerationHttpError('NOT_FOUND');
        return workshopModerationJsonResponse(
          workshopPackageReleaseGovernanceResponseCodec,
          model,
        );
      } catch (error) {
        return reportWorkshopModerationFailure(error, 'read_package_releases', request);
      }
    },
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
/** Adapters are composed lazily, after the Workshop zone gate passes. */
let requestService: WorkshopPackageReleaseReadRequestService | undefined;

export const workshopPackageReleaseGovernanceHttpHandlers =
  createWorkshopPackageReleaseGovernanceHttpHandlers({
    getRequestService: () => (
      requestService ??= createWorkshopPackageReleaseReadRuntime(requestIdentity)
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    environment: process.env,
  });
