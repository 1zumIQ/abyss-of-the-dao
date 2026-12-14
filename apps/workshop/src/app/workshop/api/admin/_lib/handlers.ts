import 'server-only';

import {
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  WorkshopIdentityError,
  grantWorkshopPublisherRoleCommandSchemaV1,
  listWorkshopAdminHistoryQuerySchemaV1,
  listWorkshopPublisherWorksQuerySchemaV1,
  listWorkshopPublishersQuerySchemaV1,
  revokeWorkshopPublisherRoleCommandSchemaV1,
  setWorkshopPublisherStatusCommandSchemaV1,
  workshopAdminHistoryCursorSchemaV1,
  workshopPublisherAdminMutationResponseSchemaV1,
  workshopPublisherDetailResponseSchemaV1,
  workshopPublisherListResponseSchemaV1,
  workshopPublisherPunishmentHistoryResponseSchemaV1,
  workshopPublisherWorksCursorSchemaV1,
  workshopPublisherWorksResponseSchemaV1,
  workshopPublisherRoleHistoryResponseSchemaV1,
  workshopRoleSchema,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  createDrizzlePublisherAdministrationPersistence,
} from '@daoyuan/workshop-governance/identity/server/publisher-administration/drizzle-persistence';
import {
  createWorkshopPublisherAdministrationService,
  type WorkshopPublisherAdministrationService,
} from '@daoyuan/workshop-governance/identity/server/publisher-administration/service';
import { withWorkshopDb } from '@/platform/database';
import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import type {
  WorkshopBrowserMutationGuardResult,
} from '@/app/workshop/api/_lib/browser-mutation';
import { z } from 'zod';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@daoyuan/workshop-administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from './http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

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

type WorkshopAdminBrowserMutationBoundary = Readonly<{
  evaluate: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => WorkshopBrowserMutationGuardResult;
}>;

type WorkshopPublisherAdminHandlerDependencies<Transaction> = Readonly<{
  requestIdentity: Pick<WorkshopRequestIdentity<Transaction>, 'readActor'>;
  runInTransaction: <Result>(
    operation: (transaction: Transaction) => Promise<Result>,
  ) => Promise<Result>;
  administration: WorkshopPublisherAdministrationService<Transaction>;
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
  const allowed = new Set(['q', 'status', 'role', 'cursor', 'limit']);
  if ([...values.keys()].some((key) => !allowed.has(key))) return null;
  const parsed = listWorkshopPublishersQuerySchemaV1.safeParse({
    ...(values.has('q') ? { search: values.get('q') } : {}),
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

function parseWorksQuery(request: Request) {
  const values = uniqueQueryValues(request);
  if (!values) return null;
  const allowed = new Set(['cursorLastPublishedAt', 'cursorPackageId', 'limit']);
  if ([...values.keys()].some((key) => !allowed.has(key))) return null;
  const hasLastPublishedAt = values.has('cursorLastPublishedAt');
  if (hasLastPublishedAt !== values.has('cursorPackageId')) return null;
  const cursor = hasLastPublishedAt
    ? workshopPublisherWorksCursorSchemaV1.safeParse({
        lastPublishedAt: values.get('cursorLastPublishedAt'),
        packageId: values.get('cursorPackageId'),
      })
    : null;
  if (cursor && !cursor.success) return null;
  const parsed = listWorkshopPublisherWorksQuerySchemaV1.safeParse({
    ...(cursor ? { cursor: cursor.data } : {}),
    ...(values.has('limit') ? { limit: parsePositiveInteger(values.get('limit')) } : {}),
  });
  return parsed.success ? parsed.data : null;
}

export function createWorkshopPublisherAdminHttpHandlers<Transaction>(
  dependencies: WorkshopPublisherAdminHandlerDependencies<Transaction>,
) {
  /** Persistence re-reads the actor in the transaction and owns the `manage_roles` check. */
  function withActor<Result>(
    request: Request,
    operation: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
  ): Effect.Effect<Result, unknown> {
    return Effect.gen(function* () {
      const actor = yield* portStep(() => dependencies.requestIdentity.readActor(
        request,
        dependencies.environment,
      ));
      if (!actor) {
        return yield* Effect.fail(new WorkshopIdentityError(
          'FORBIDDEN',
          'Workshop administration permission is required',
        ));
      }
      return yield* portStep(() => dependencies.runInTransaction((transaction) => operation(actor, transaction)));
    }).pipe(Effect.withSpan('workshop.api.with-actor'));
  }

  /** Runs one administration operation as the actor and encodes its result. */
  const respondAsActor = Effect.fn('workshop.api.respond-as-actor')(function* (
    request: Request,
    operation: string,
    schema: z.ZodType,
    run: (actor: WorkshopActor, transaction: Transaction) => Promise<unknown>,
  ): Effect.fn.Return<Response, unknown> {
    return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
      const data = yield* withActor(request, run);
      return workshopBrowserJsonResponse(schema, {
        schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
        data,
      }, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
    }), {
      request,
      subsystem: 'administration',
      operation,
      project: projectWorkshopPublisherAdminHttpError,
    }));
  });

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

  const assertPrimarySession = Effect.fn('workshop.api.assert-primary-session')(function* (
    request: Request,
    operation: string,
  ): Effect.fn.Return<Response | null, unknown> {
    return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
      yield* portStep(() => dependencies.requirePrimarySession(
        request,
        dependencies.environment,
      ));
      return null;
    }), {
      request,
      subsystem: 'administration',
      operation,
      project: projectWorkshopPublisherAdminHttpError,
    }));
  });

  function listPublishers(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const unauthenticated = yield* assertPrimarySession(request, 'list_publishers');
      if (unauthenticated) return unauthenticated;
      const query = parsePublisherListQuery(request);
      if (!query) return workshopPublisherAdminHttpError('INVALID_REQUEST');
      return yield* respondAsActor(
        request,
        'list_publishers',
        workshopPublisherListResponseSchemaV1,
        (actor, transaction) => (
          dependencies.administration.listPublishers(actor, transaction, query)
        ),
      );
    }));
  }

  function getPublisher(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const unauthenticated = yield* assertPrimarySession(request, 'get_publisher');
      if (unauthenticated) return unauthenticated;
      const parameters = yield* readWorkshopRouteParameters(params, publisherParametersSchema);
      if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
      if (!hasNoQueryParameters(request)) {
        return workshopPublisherAdminHttpError('INVALID_REQUEST');
      }
      return yield* respondAsActor(
        request,
        'get_publisher',
        workshopPublisherDetailResponseSchemaV1,
        (actor, transaction) => (
          dependencies.administration.getPublisher(actor, transaction, parameters.publisherId)
        ),
      );
    }));
  }

  function listPunishments(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const unauthenticated = yield* assertPrimarySession(request, 'list_punishments');
      if (unauthenticated) return unauthenticated;
      const parameters = yield* readWorkshopRouteParameters(params, publisherParametersSchema);
      if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
      const query = parseHistoryQuery(request);
      if (!query) return workshopPublisherAdminHttpError('INVALID_REQUEST');
      return yield* respondAsActor(
        request,
        'list_punishments',
        workshopPublisherPunishmentHistoryResponseSchemaV1,
        (actor, transaction) => (
          dependencies.administration.listPunishments(actor, transaction, parameters.publisherId, query)
        ),
      );
    }));
  }

  function listWorks(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const unauthenticated = yield* assertPrimarySession(request, 'list_publisher_works');
      if (unauthenticated) return unauthenticated;
      const parameters = yield* readWorkshopRouteParameters(params, publisherParametersSchema);
      if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
      const query = parseWorksQuery(request);
      if (!query) return workshopPublisherAdminHttpError('INVALID_REQUEST');
      return yield* respondAsActor(
        request,
        'list_publisher_works',
        workshopPublisherWorksResponseSchemaV1,
        (actor, transaction) => (
          dependencies.administration.listWorks(actor, transaction, parameters.publisherId, query)
        ),
      );
    }));
  }

  function listRoleHistory(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const unauthenticated = yield* assertPrimarySession(request, 'list_role_history');
      if (unauthenticated) return unauthenticated;
      const parameters = yield* readWorkshopRouteParameters(params, publisherParametersSchema);
      if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
      const query = parseHistoryQuery(request);
      if (!query) return workshopPublisherAdminHttpError('INVALID_REQUEST');
      return yield* respondAsActor(
        request,
        'list_role_history',
        workshopPublisherRoleHistoryResponseSchemaV1,
        (actor, transaction) => (
          dependencies.administration.listRoleHistory(actor, transaction, parameters.publisherId, query)
        ),
      );
    }));
  }

  function setStatus(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const unauthenticated = yield* assertPrimarySession(request, 'set_publisher_status');
      if (unauthenticated) return unauthenticated;
      const denied = assertMutationBoundary(request, 'set_publisher_status');
      if (denied) return denied;
      const parameters = yield* readWorkshopRouteParameters(params, publisherParametersSchema);
      if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
      if (!hasNoQueryParameters(request)) {
        return workshopPublisherAdminHttpError('INVALID_REQUEST');
      }
      const body = yield* parseWorkshopJson(
        request,
        setWorkshopPublisherStatusCommandSchemaV1,
      );
      if (!body.ok) return workshopPublisherAdminHttpError(body.code, body.status);
      if (body.value.data.publisherId !== parameters.publisherId) {
        return workshopPublisherAdminHttpError('INVALID_REQUEST');
      }
      return yield* respondAsActor(
        request,
        'set_publisher_status',
        workshopPublisherAdminMutationResponseSchemaV1,
        (actor, transaction) => (
          dependencies.administration.setStatus(actor, transaction, body.value)
        ),
      );
    }));
  }

  function mutateRole(
    request: Request,
    params: Promise<DynamicParameters>,
    action: 'grant' | 'revoke',
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const operation = action === 'grant' ? 'grant_publisher_role' : 'revoke_publisher_role';
      const unauthenticated = yield* assertPrimarySession(request, operation);
      if (unauthenticated) return unauthenticated;
      const denied = assertMutationBoundary(request, operation);
      if (denied) return denied;
      const parameters = yield* readWorkshopRouteParameters(params, publisherRoleParametersSchema);
      if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
      if (!hasNoQueryParameters(request)) {
        return workshopPublisherAdminHttpError('INVALID_REQUEST');
      }
      const body = yield* parseWorkshopJson(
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
      return yield* respondAsActor(
        request,
        operation,
        workshopPublisherAdminMutationResponseSchemaV1,
        (actor, transaction) => (
          action === 'grant'
            ? dependencies.administration.grantRole(actor, transaction, body.value)
            : dependencies.administration.revokeRole(actor, transaction, body.value)
        ),
      );
    }));
  }

  return Object.freeze({
    listPublishers,
    getPublisher,
    listPunishments,
    listWorks,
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

/** These factories read no configuration; each request opens its database inside the transaction. */
export const workshopPublisherAdminHttpHandlers =
  createWorkshopPublisherAdminHttpHandlers({
    requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
    runInTransaction: (operation) => withWorkshopDb(
      (database) => database.transaction(operation),
    ),
    administration: createWorkshopPublisherAdministrationService(
      createDrizzlePublisherAdministrationPersistence(),
    ),
    requirePrimarySession: requirePrimaryAdministrationSession,
    mutationBoundary: { evaluate: evaluateWorkshopBrowserMutation },
    environment: process.env,
  });
