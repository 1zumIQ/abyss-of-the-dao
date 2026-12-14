import 'server-only';

import { z } from 'zod';

import type {
  WorkshopBrowserMutationGuardResult,
} from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  hasNoRequestBody,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import {
  cleanupReprocessCommandSchemaV1,
  listWorkshopPrivateObjectCleanupQuerySchemaV1,
  listWorkshopPublicationCleanupQuerySchemaV1,
  listWorkshopScriptReviewReportCleanupQuerySchemaV1,
  listWorkshopUploadCleanupQuerySchemaV1,
  workshopPrivateObjectCleanupListResponseCodec,
  workshopPrivateObjectCleanupReprocessResponseCodec,
  workshopPublicationCleanupListResponseCodec,
  workshopPublicationCleanupReprocessResponseCodec,
  workshopScriptReviewReportCleanupListResponseCodec,
  workshopScriptReviewReportCleanupReprocessResponseCodec,
  workshopUploadCleanupListResponseCodec,
  workshopUploadCleanupReprocessResponseCodec,
} from '@daoyuan/workshop-administration/domain';
import {
  createWorkshopCleanupAdministration,
  type WorkshopCleanupAdministration,
} from '@daoyuan/workshop-administration/server/cleanup/operations';
import {
  createDrizzleCleanupAdministrationPersistence,
} from '@daoyuan/workshop-administration/server/cleanup/drizzle-persistence';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { workshopCleanupAdministrationCollaborators } from '@/app/workshop/_lib/cleanup-administration-runtime';
import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@daoyuan/workshop-administration/server/access-policy';

import {
  projectWorkshopCleanupAdministrationHttpError,
  workshopCleanupAdministrationHttpError,
} from './cleanup-http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

const uploadParametersSchema = z.object({ uploadIntentId: z.uuidv7() });
const privateObjectParametersSchema = z.object({ privateObjectId: z.uuidv7() });
const publicationParametersSchema = z.object({ cleanupBatchId: z.uuidv7() });
const scriptReviewReportParametersSchema = z.object({ packageRecordId: z.uuidv7() });

type WorkshopCleanupAdministrationHandlerDependencies = Readonly<{
  administration: WorkshopCleanupAdministration;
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

function isWorkshopEnabled(environment: WorkshopEnvironment): boolean {
  return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
}

function singletonSearch(
  request: Request,
  allowed: ReadonlySet<string>,
): Readonly<Record<string, string>> | null {
  const output: Record<string, string> = {};
  for (const [key, value] of new URL(request.url).searchParams) {
    if (!allowed.has(key) || key in output) return null;
    output[key] = value;
  }
  return output;
}

function parseLimit(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  return /^(?:[1-9]|[1-4][0-9]|50)$/u.test(value) ? Number(value) : Number.NaN;
}

/**
 * A cleanup list's query parser: `cursorPlannedAt` and the lane's cursor ID
 * parameter, both or neither, and an optional `limit`.
 */
function cleanupListQuery<Query>(
  schema: z.ZodType<Query>,
  idParameter: string,
  idField: string,
): (request: Request) => Query | null {
  return (request) => {
    const values = singletonSearch(request, new Set(['cursorPlannedAt', idParameter, 'limit']));
    if (!values) return null;
    const plannedAt = values.cursorPlannedAt;
    const id = values[idParameter];
    if ((plannedAt === undefined) !== (id === undefined)) return null;
    const parsed = schema.safeParse({
      cursor: plannedAt && id ? { plannedAt, [idField]: id } : null,
      limit: parseLimit(values.limit) ?? 30,
    });
    return parsed.success ? parsed.data : null;
  };
}

const parseUploadQuery = cleanupListQuery(
  listWorkshopUploadCleanupQuerySchemaV1,
  'cursorUploadIntentId',
  'uploadIntentId',
);
const parsePrivateObjectQuery = cleanupListQuery(
  listWorkshopPrivateObjectCleanupQuerySchemaV1,
  'cursorPrivateObjectId',
  'privateObjectId',
);
const parsePublicationQuery = cleanupListQuery(
  listWorkshopPublicationCleanupQuerySchemaV1,
  'cursorCleanupBatchId',
  'cleanupBatchId',
);
const parseScriptReviewReportQuery = cleanupListQuery(
  listWorkshopScriptReviewReportCleanupQuerySchemaV1,
  'cursorPackageRecordId',
  'packageRecordId',
);

type ResponseCodec<Data> = Readonly<{
  currentSchema: z.ZodType<unknown>;
  encode: (data: Data) => unknown;
}>;

export function createWorkshopCleanupAdministrationHttpHandlers(
  dependencies: WorkshopCleanupAdministrationHandlerDependencies,
) {
  function disabled(): Response | null {
    return isWorkshopEnabled(dependencies.environment)
      ? null
      : workshopCleanupAdministrationHttpError('NOT_FOUND');
  }

  function assertMutationBoundary(request: Request): Response | null {
    const result = dependencies.evaluateMutationRequest(
      request,
      dependencies.environment,
    );
    if (result.ok) return null;
    return workshopCleanupAdministrationHttpError(
      result.reason === 'CONFIGURATION_INVALID' ? 'SERVICE_UNAVAILABLE' : 'NOT_FOUND',
    );
  }

  const assertPrimarySession = Effect.fn('workshop.api.assert-primary-session')(function* (
    request: Request,
    operation: string,
  ): Effect.fn.Return<Response | null, unknown> {
    return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
      yield* portStep(() => dependencies.requirePrimarySession(request, dependencies.environment));
      return null;
    }), {
      request,
      subsystem: 'administration',
      operation,
      project: projectWorkshopCleanupAdministrationHttpError,
    }));
  });

  function respond<Data>(
    request: Request,
    operation: string,
    codec: ResponseCodec<Data>,
    run: () => Promise<Readonly<{ data: Data; status?: number }>>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
        const { data, status } = yield* portStep(() => run());
        return workshopBrowserJsonResponse(
          codec.currentSchema,
          codec.encode(data),
          { status: status ?? 200, headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
        );
      }), {
        request,
        subsystem: 'administration',
        operation,
        project: projectWorkshopCleanupAdministrationHttpError,
      }));
    }));
  }

  function list<Query, Data>(
    request: Request,
    operation: string,
    parseQuery: (request: Request) => Query | null,
    codec: ResponseCodec<Data>,
    read: (
      request: Request,
      query: Query,
      environment: WorkshopEnvironment,
    ) => Promise<Data>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const unauthenticated = yield* assertPrimarySession(request, operation);
      if (unauthenticated) return unauthenticated;
      if (!hasNoRequestBody(request)) {
        return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
      }
      const query = parseQuery(request);
      if (!query) return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
      return yield* portStep(() => respond(request, operation, codec, () => runPromise(Effect.gen(function* () {
    return ({
        data: (yield* portStep(() => read(request, query, dependencies.environment))),
      });
  }))));
    }));
  }

  function reprocess<Target, Data>(
    request: Request,
    params: Promise<DynamicParameters>,
    operation: string,
    parametersSchema: z.ZodType<Target>,
    codec: ResponseCodec<Data>,
    run: (
      target: Target,
      command: z.infer<typeof cleanupReprocessCommandSchemaV1>,
      environment: WorkshopEnvironment,
    ) => Promise<Readonly<{ data: Data; created: boolean }>>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const denied = assertMutationBoundary(request);
      if (denied) return denied;
      const unauthenticated = yield* assertPrimarySession(request, operation);
      if (unauthenticated) return unauthenticated;
      const parameters = yield* readWorkshopRouteParameters(params, parametersSchema);
      if (!parameters) return workshopCleanupAdministrationHttpError('NOT_FOUND');
      if (!hasNoQueryParameters(request)) {
        return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
      }
      const body = yield* parseWorkshopJson(request, cleanupReprocessCommandSchemaV1);
      if (!body.ok) return workshopCleanupAdministrationHttpError(body.code, body.status);
      return yield* portStep(() => respond(request, operation, codec, () => runPromise(Effect.gen(function* () {
        const outcome = yield* portStep(() => run(parameters, body.value, dependencies.environment));
        return { data: outcome.data, status: outcome.created ? 201 : 200 };
      }))));
    }));
  }

  const { administration } = dependencies;

  return Object.freeze({
    listPrivateObjectCleanup: (request: Request) => list(
      request,
      'list_private_object_cleanup',
      parsePrivateObjectQuery,
      workshopPrivateObjectCleanupListResponseCodec,
      administration.listPrivateObjectCleanup,
    ),
    listPublicationCleanup: (request: Request) => list(
      request,
      'list_publication_cleanup',
      parsePublicationQuery,
      workshopPublicationCleanupListResponseCodec,
      administration.listPublicationCleanup,
    ),
    listScriptReviewReportCleanup: (request: Request) => list(
      request,
      'list_script_review_report_cleanup',
      parseScriptReviewReportQuery,
      workshopScriptReviewReportCleanupListResponseCodec,
      administration.listScriptReviewReportCleanup,
    ),
    listUploadCleanup: (request: Request) => list(
      request,
      'list_upload_cleanup',
      parseUploadQuery,
      workshopUploadCleanupListResponseCodec,
      administration.listUploadCleanup,
    ),
    reprocessPrivateObjectCleanup: (
      request: Request,
      params: Promise<DynamicParameters>,
    ) => reprocess(
      request,
      params,
      'reprocess_private_object_cleanup',
      privateObjectParametersSchema,
      workshopPrivateObjectCleanupReprocessResponseCodec,
      ({ privateObjectId }, command, environment) => (
        administration.reprocessPrivateObjectCleanup(request, privateObjectId, command, environment)
      ),
    ),
    reprocessPublicationCleanup: (
      request: Request,
      params: Promise<DynamicParameters>,
    ) => reprocess(
      request,
      params,
      'reprocess_publication_cleanup',
      publicationParametersSchema,
      workshopPublicationCleanupReprocessResponseCodec,
      ({ cleanupBatchId }, command, environment) => (
        administration.reprocessPublicationCleanup(request, cleanupBatchId, command, environment)
      ),
    ),
    reprocessScriptReviewReportCleanup: (
      request: Request,
      params: Promise<DynamicParameters>,
    ) => reprocess(
      request,
      params,
      'reprocess_script_review_report_cleanup',
      scriptReviewReportParametersSchema,
      workshopScriptReviewReportCleanupReprocessResponseCodec,
      ({ packageRecordId }, command, environment) => (
        administration.reprocessScriptReviewReportCleanup(
          request,
          packageRecordId,
          command,
          environment,
        )
      ),
    ),
    reprocessUploadCleanup: (
      request: Request,
      params: Promise<DynamicParameters>,
    ) => reprocess(
      request,
      params,
      'reprocess_upload_cleanup',
      uploadParametersSchema,
      workshopUploadCleanupReprocessResponseCodec,
      ({ uploadIntentId }, command, environment) => (
        administration.reprocessUploadCleanup(request, uploadIntentId, command, environment)
      ),
    ),
  });
}

export const workshopCleanupAdministrationHttpHandlers =
  createWorkshopCleanupAdministrationHttpHandlers({
    administration: createWorkshopCleanupAdministration({
      identity: createWorkshopRegistryBackedRequestIdentity(),
      persistence: createDrizzleCleanupAdministrationPersistence(
        workshopCleanupAdministrationCollaborators,
      ),
      deferOutbox: deferWorkshopCleanupOutbox,
    }),
    requirePrimarySession: requirePrimaryAdministrationSession,
    evaluateMutationRequest: evaluateWorkshopBrowserMutation,
    environment: process.env,
  });
