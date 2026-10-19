import 'server-only';

import { z } from 'zod';

import type {
  WorkshopBrowserMutationGuardResult,
} from '@/app/workshop/api/_lib/browser-mutation';
import {
  hasNoQueryParameters,
  hasNoRequestBody,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import {
  cleanupReprocessCommandSchemaV1,
  listWorkshopPrivateObjectCleanupQuerySchemaV1,
  listWorkshopPublicationCleanupQuerySchemaV1,
  listWorkshopUploadCleanupQuerySchemaV1,
  workshopPrivateObjectCleanupListResponseCodec,
  workshopPrivateObjectCleanupReprocessResponseCodec,
  workshopPublicationCleanupListResponseCodec,
  workshopPublicationCleanupReprocessResponseCodec,
  workshopUploadCleanupListResponseCodec,
  workshopUploadCleanupReprocessResponseCodec,
} from '@/modules/administration/domain';
import type {
  WorkshopCleanupAdministrationRequestService,
} from '@/modules/administration/server/cleanup-request-service';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  requirePrimaryAdministrationSession,
} from '@/modules/administration/server/access-policy';
import {
  createWorkshopCleanupAdministrationRuntime,
} from '@/modules/administration/server/cleanup-runtime';

import {
  WORKSHOP_CLEANUP_ADMINISTRATION_NO_STORE_HEADERS,
  projectWorkshopCleanupAdministrationHttpError,
  workshopCleanupAdministrationHttpError,
} from './cleanup-http';

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

const uploadParametersSchema = z.object({ uploadIntentId: z.uuidv7() });
const privateObjectParametersSchema = z.object({ privateObjectId: z.uuidv7() });
const publicationParametersSchema = z.object({ cleanupBatchId: z.uuidv7() });

export type WorkshopCleanupAdministrationHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopCleanupAdministrationRequestService;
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

function parseUploadQuery(request: Request) {
  const values = singletonSearch(
    request,
    new Set(['cursorPlannedAt', 'cursorUploadIntentId', 'limit']),
  );
  if (!values) return null;
  const cursorFields = [values.cursorPlannedAt, values.cursorUploadIntentId];
  if (cursorFields.filter((value) => value !== undefined).length % 2 !== 0) return null;
  const parsed = listWorkshopUploadCleanupQuerySchemaV1.safeParse({
    cursor: values.cursorPlannedAt && values.cursorUploadIntentId ? {
      plannedAt: values.cursorPlannedAt,
      uploadIntentId: values.cursorUploadIntentId,
    } : null,
    limit: parseLimit(values.limit) ?? 30,
  });
  return parsed.success ? parsed.data : null;
}

function parsePrivateObjectQuery(request: Request) {
  const values = singletonSearch(
    request,
    new Set(['cursorPlannedAt', 'cursorPrivateObjectId', 'limit']),
  );
  if (!values) return null;
  const cursorFields = [values.cursorPlannedAt, values.cursorPrivateObjectId];
  if (cursorFields.filter((value) => value !== undefined).length % 2 !== 0) return null;
  const parsed = listWorkshopPrivateObjectCleanupQuerySchemaV1.safeParse({
    cursor: values.cursorPlannedAt && values.cursorPrivateObjectId ? {
      plannedAt: values.cursorPlannedAt,
      privateObjectId: values.cursorPrivateObjectId,
    } : null,
    limit: parseLimit(values.limit) ?? 30,
  });
  return parsed.success ? parsed.data : null;
}

function parsePublicationQuery(request: Request) {
  const values = singletonSearch(
    request,
    new Set(['cursorPlannedAt', 'cursorCleanupBatchId', 'limit']),
  );
  if (!values) return null;
  const cursorFields = [values.cursorPlannedAt, values.cursorCleanupBatchId];
  if (cursorFields.filter((value) => value !== undefined).length % 2 !== 0) return null;
  const parsed = listWorkshopPublicationCleanupQuerySchemaV1.safeParse({
    cursor: values.cursorPlannedAt && values.cursorCleanupBatchId ? {
      plannedAt: values.cursorPlannedAt,
      cleanupBatchId: values.cursorCleanupBatchId,
    } : null,
    limit: parseLimit(values.limit) ?? 30,
  });
  return parsed.success ? parsed.data : null;
}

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

  async function assertPrimarySession(
    request: Request,
    operation: string,
  ): Promise<Response | null> {
    try {
      await dependencies.requirePrimarySession(request, dependencies.environment);
      return null;
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'administration',
        operation,
        projectWorkshopCleanupAdministrationHttpError,
        request,
      );
    }
  }

  async function listUploadCleanup(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request, 'list_upload_cleanup');
    if (unauthenticated) return unauthenticated;
    if (!hasNoRequestBody(request)) {
      return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
    }
    const query = parseUploadQuery(request);
    if (!query) return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
    try {
      const data = await dependencies.getRequestService().listUploadCleanup(
        request,
        query,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(
        workshopUploadCleanupListResponseCodec.currentSchema,
        workshopUploadCleanupListResponseCodec.encode(data),
        { headers: WORKSHOP_CLEANUP_ADMINISTRATION_NO_STORE_HEADERS },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'administration',
        'list_upload_cleanup',
        projectWorkshopCleanupAdministrationHttpError,
        request,
      );
    }
  }

  async function listPrivateObjectCleanup(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request, 'list_private_object_cleanup');
    if (unauthenticated) return unauthenticated;
    if (!hasNoRequestBody(request)) {
      return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
    }
    const query = parsePrivateObjectQuery(request);
    if (!query) return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
    try {
      const data = await dependencies.getRequestService().listPrivateObjectCleanup(
        request,
        query,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(
        workshopPrivateObjectCleanupListResponseCodec.currentSchema,
        workshopPrivateObjectCleanupListResponseCodec.encode(data),
        { headers: WORKSHOP_CLEANUP_ADMINISTRATION_NO_STORE_HEADERS },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'administration',
        'list_private_object_cleanup',
        projectWorkshopCleanupAdministrationHttpError,
        request,
      );
    }
  }

  async function listPublicationCleanup(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const unauthenticated = await assertPrimarySession(request, 'list_publication_cleanup');
    if (unauthenticated) return unauthenticated;
    if (!hasNoRequestBody(request)) {
      return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
    }
    const query = parsePublicationQuery(request);
    if (!query) return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
    try {
      const data = await dependencies.getRequestService().listPublicationCleanup(
        request,
        query,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(
        workshopPublicationCleanupListResponseCodec.currentSchema,
        workshopPublicationCleanupListResponseCodec.encode(data),
        { headers: WORKSHOP_CLEANUP_ADMINISTRATION_NO_STORE_HEADERS },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'administration',
        'list_publication_cleanup',
        projectWorkshopCleanupAdministrationHttpError,
        request,
      );
    }
  }

  async function reprocessUploadCleanup(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const unauthenticated = await assertPrimarySession(request, 'reprocess_upload_cleanup');
    if (unauthenticated) return unauthenticated;
    const parameters = await readParameters(params, uploadParametersSchema);
    if (!parameters) return workshopCleanupAdministrationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(request, cleanupReprocessCommandSchemaV1);
    if (!body.ok) return workshopCleanupAdministrationHttpError(body.code, body.status);
    try {
      const outcome = await dependencies.getRequestService().reprocessUploadCleanup(
        request,
        parameters.uploadIntentId,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(
        workshopUploadCleanupReprocessResponseCodec.currentSchema,
        workshopUploadCleanupReprocessResponseCodec.encode(outcome.data),
        {
          status: outcome.created ? 201 : 200,
          headers: WORKSHOP_CLEANUP_ADMINISTRATION_NO_STORE_HEADERS,
        },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'administration',
        'reprocess_upload_cleanup',
        projectWorkshopCleanupAdministrationHttpError,
        request,
      );
    }
  }

  async function reprocessPrivateObjectCleanup(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const unauthenticated = await assertPrimarySession(
      request,
      'reprocess_private_object_cleanup',
    );
    if (unauthenticated) return unauthenticated;
    const parameters = await readParameters(params, privateObjectParametersSchema);
    if (!parameters) return workshopCleanupAdministrationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(request, cleanupReprocessCommandSchemaV1);
    if (!body.ok) return workshopCleanupAdministrationHttpError(body.code, body.status);
    try {
      const outcome = await dependencies.getRequestService().reprocessPrivateObjectCleanup(
        request,
        parameters.privateObjectId,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(
        workshopPrivateObjectCleanupReprocessResponseCodec.currentSchema,
        workshopPrivateObjectCleanupReprocessResponseCodec.encode(outcome.data),
        {
          status: outcome.created ? 201 : 200,
          headers: WORKSHOP_CLEANUP_ADMINISTRATION_NO_STORE_HEADERS,
        },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'administration',
        'reprocess_private_object_cleanup',
        projectWorkshopCleanupAdministrationHttpError,
        request,
      );
    }
  }

  async function reprocessPublicationCleanup(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const unauthenticated = await assertPrimarySession(
      request,
      'reprocess_publication_cleanup',
    );
    if (unauthenticated) return unauthenticated;
    const parameters = await readParameters(params, publicationParametersSchema);
    if (!parameters) return workshopCleanupAdministrationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopCleanupAdministrationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(request, cleanupReprocessCommandSchemaV1);
    if (!body.ok) return workshopCleanupAdministrationHttpError(body.code, body.status);
    try {
      const outcome = await dependencies.getRequestService().reprocessPublicationCleanup(
        request,
        parameters.cleanupBatchId,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(
        workshopPublicationCleanupReprocessResponseCodec.currentSchema,
        workshopPublicationCleanupReprocessResponseCodec.encode(outcome.data),
        {
          status: outcome.created ? 201 : 200,
          headers: WORKSHOP_CLEANUP_ADMINISTRATION_NO_STORE_HEADERS,
        },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'administration',
        'reprocess_publication_cleanup',
        projectWorkshopCleanupAdministrationHttpError,
        request,
      );
    }
  }

  return Object.freeze({
    listPrivateObjectCleanup,
    listPublicationCleanup,
    listUploadCleanup,
    reprocessPrivateObjectCleanup,
    reprocessPublicationCleanup,
    reprocessUploadCleanup,
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
const requestService = createWorkshopCleanupAdministrationRuntime(requestIdentity);

export const workshopCleanupAdministrationHttpHandlers =
  createWorkshopCleanupAdministrationHttpHandlers({
    getRequestService: () => requestService,
    requirePrimarySession: requirePrimaryAdministrationSession,
    evaluateMutationRequest: evaluateWorkshopBrowserMutation,
    environment: process.env,
  });
