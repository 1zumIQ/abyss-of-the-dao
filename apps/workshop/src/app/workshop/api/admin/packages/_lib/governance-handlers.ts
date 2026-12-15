import 'server-only';

import {
  listWorkshopPackageGovernanceQuerySchemaV1,
  WorkshopPackageGovernanceSchemaVersion,
  workshopPackageGovernanceCursorSchemaV1,
  workshopPackageGovernanceResponseCodec,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  listWorkshopPublishedPackages,
} from '@daoyuan/workshop-governance/moderation/server/package-governance';
import {
  requirePrimaryAdministrationSession,
} from '@daoyuan/workshop-administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { createWorkshopModerationReader } from './reader';
import {
  openWorkshopModerationRequest,
  readWorkshopModerationQuery,
  respondWorkshopModerationRoute,
  workshopModerationHttpError,
  workshopModerationValidatedJsonResponse,
  type WorkshopModerationHandlerDependencies,
} from './http';

const LIMIT_PATTERN = /^(?:[1-9]|[1-9]\d|100)$/u;
const QUERY_KEYS: ReadonlySet<string> = new Set([
  'schemaVersion',
  'q',
  'packageType',
  'deletion',
  'cursorFirstPublishedAt',
  'cursorPackageId',
  'limit',
]);

export function parsePackageGovernanceQuery(request: Request) {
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
    ...(values.has('q') ? { search: values.get('q') } : {}),
    ...(values.has('packageType') ? { packageType: values.get('packageType') } : {}),
    ...(values.has('deletion') ? { deletion: values.get('deletion') } : {}),
    ...(cursor ? { cursor: cursor.data } : {}),
    ...(limit === undefined ? {} : { limit: Number(limit) }),
  });
  return parsed.success ? parsed.data : null;
}

export function createPackageGovernanceHandlers(
  dependencies: WorkshopModerationHandlerDependencies,
) {
  const read = createWorkshopModerationReader(dependencies.requestIdentity, {
    authenticationRequired:
      'A verified Discord session is required for Workshop package governance',
    forbidden: 'The current Workshop profile cannot govern published packages',
  });
  return Object.freeze({
    listPublishedPackages(request: Request): Promise<Response> {
      return runPromise(Effect.gen(function* () {
        const closed = yield* portStep(() => openWorkshopModerationRequest(
          dependencies,
          request,
          'list_published_packages',
        ));
        if (closed) return closed;
        const query = parsePackageGovernanceQuery(request);
        if (!query) return workshopModerationHttpError('INVALID_REQUEST');
        return yield* portStep(() => respondWorkshopModerationRoute('list_published_packages', request, () => runPromise(Effect.gen(function* () {
          // The persistence adapter validated the page it built.
          return workshopModerationValidatedJsonResponse(
            workshopPackageGovernanceResponseCodec,
            (yield* portStep(() => read(
              request,
              dependencies.environment,
              (actor, transaction) => listWorkshopPublishedPackages(
                actor,
                transaction,
                query,
              ),
            ))),
          );
        }))));
      }));
    },
  });
}

export const packageGovernanceHandlers = createPackageGovernanceHandlers({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  requirePrimarySession: requirePrimaryAdministrationSession,
  environment: process.env,
});
