import 'server-only';

import {
  NOTIFICATION_ERROR_HTTP_STATUS,
  adminNotificationCodec,
  adminNotificationListCodec,
  createNotificationCommandCodec,
  deleteNotificationCommandCodec,
  deleteNotificationResultCodec,
  editNotificationCommandCodec,
  notificationErrorCodec,
  notificationIdSchema,
  notificationListQuerySchema,
  type NotificationErrorCode,
} from '@daoyuan/notifications/contracts';
import { isAuthenticWorkshopIdentityError } from '@/modules/identity/domain/contracts';
import { workshopBrowserJsonResponse, WORKSHOP_API_RESPONSE_SECURITY_HEADERS } from '@/platform/browser-json';
import { reportWorkshopHttpFailure } from '@/platform/observability';
import { readWorkshopFailurePhase } from '@/platform/observability/server/failure-phase';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';
import type { z } from 'zod';

type Environment = Readonly<Record<string, string | undefined>>;

// Covers the bounded text fields even when JSON escapes each UTF-16 code unit,
// including the maximum poll/option structure, without changing other APIs.
const NOTIFICATION_ADMIN_JSON_MAX_BYTES = 1024 * 1024;

export type NotificationAdministrationBackend = Readonly<{
  list(page: number): Promise<unknown>;
  get(id: string): Promise<unknown>;
  create(id: string, command: unknown): Promise<unknown>;
  edit(id: string, command: unknown): Promise<unknown>;
  remove(id: string, command: unknown): Promise<unknown>;
}>;

type Dependencies = Readonly<{
  environment: Environment;
  requireAccess(request: Request, environment: Environment): Promise<void>;
  evaluateMutation(request: Request, environment: Environment): Readonly<{ ok: true }> | Readonly<{ ok: false; reason: string }>;
  parseJson<Value>(request: Request, schema: z.ZodType<Value>, options: Readonly<{ maxBytes: number }>): Promise<Readonly<{ ok: true; value: Value }> | Readonly<{ ok: false }>>;
  backend: NotificationAdministrationBackend;
}>;

const noStoreHeaders = { 'Cache-Control': 'private, no-store', ...WORKSHOP_API_RESPONSE_SECURITY_HEADERS };

function hasNoQueryParameters(request: Request): boolean {
  return [...new URL(request.url).searchParams].length === 0;
}
function hasNoRequestBody(request: Request): boolean {
  const length = request.headers.get('content-length');
  return request.body === null && !request.headers.has('transfer-encoding') && (length === null || /^\s*0\s*$/u.test(length));
}

function notificationAdministrationError(code: NotificationErrorCode): Response {
  return workshopBrowserJsonResponse(notificationErrorCodec.currentSchema,
    notificationErrorCodec.encode({ code }), { status: NOTIFICATION_ERROR_HTTP_STATUS[code], headers: noStoreHeaders });
}

type NotificationAdministrationOperation = 'list' | 'get' | 'create' | 'edit' | 'remove';

function projectFailure(
  error: unknown,
  request: Request,
  operation: NotificationAdministrationOperation,
): Response {
  if (isAuthenticWorkshopIdentityError(error)) {
    return notificationAdministrationError(error.code === 'AUTHENTICATION_REQUIRED' ? 'UNAUTHENTICATED' : 'FORBIDDEN');
  }
  // A transient recipient ID can be in an input validation error. Never serialize
  // or log raw command errors from this administration boundary: report only the
  // allowlisted classification and runtime flags of the storage RPC failure.
  const response = notificationAdministrationError('UNAVAILABLE');
  return reportWorkshopHttpFailure(
    reportWorkshopFailure,
    new Error('Notification administration storage failed'),
    'administration',
    `notifications_${operation}`,
    {
      response,
      status: response.status,
      code: 'UNAVAILABLE',
      errorProjection: { kind: 'NotificationStorageError', ...readWorkshopFailurePhase(error) },
    },
    request,
  );
}

function notificationResponse(
  raw: unknown,
  codec: Readonly<{ currentSchema: z.ZodType; decode(value: unknown): unknown }>,
  request: Request,
  operation: NotificationAdministrationOperation,
): Response {
  const error = notificationErrorCodec.safeDecode(raw);
  if (error.success) {
    const code = error.data.data.code;
    const response = notificationAdministrationError(code);
    // Domain rejections are expected; storage-reported 5xx outcomes are failures.
    return response.status < 500 ? response : reportWorkshopHttpFailure(
      reportWorkshopFailure,
      new Error('Notification administration storage rejected the command'),
      'administration',
      `notifications_${operation}`,
      { response, status: response.status, code, errorProjection: { kind: 'NotificationStorageResult', code } },
      request,
    );
  }
  return workshopBrowserJsonResponse(codec.currentSchema, codec.decode(raw), { headers: noStoreHeaders });
}

/** One owning HTTP adapter for notification administration; no domain service chain. */
export function createNotificationAdministrationHandlers(dependencies: Dependencies) {
  async function guard(request: Request, mutation: boolean): Promise<Response | null> {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') return notificationAdministrationError('NOT_FOUND');
    if (mutation) {
      const boundary = dependencies.evaluateMutation(request, dependencies.environment);
      if (!boundary.ok) return notificationAdministrationError(boundary.reason === 'CONFIGURATION_INVALID' ? 'UNAVAILABLE' : 'NOT_FOUND');
    }
    await dependencies.requireAccess(request, dependencies.environment);
    return null;
  }

  return {
    async list(request: Request): Promise<Response> {
      try {
        const denied = await guard(request, false);
        if (denied) return denied;
        const search = new URL(request.url).searchParams;
        if (!hasNoRequestBody(request) || search.getAll('page').length > 1 || [...search.keys()].some((key) => key !== 'page')) return notificationAdministrationError('INVALID_REQUEST');
        const query = notificationListQuerySchema.safeParse({ page: search.get('page') ?? undefined });
        if (!query.success) return notificationAdministrationError('INVALID_REQUEST');
        return notificationResponse(await dependencies.backend.list(query.data.page), adminNotificationListCodec, request, 'list');
      } catch (error) { return projectFailure(error, request, 'list'); }
    },
    async get(request: Request, id: string): Promise<Response> {
      try {
        const denied = await guard(request, false);
        if (denied) return denied;
        if (!notificationIdSchema.safeParse(id).success || !hasNoQueryParameters(request) || !hasNoRequestBody(request)) return notificationAdministrationError('INVALID_REQUEST');
        return notificationResponse(await dependencies.backend.get(id), adminNotificationCodec, request, 'get');
      } catch (error) { return projectFailure(error, request, 'get'); }
    },
    async create(request: Request): Promise<Response> {
      try {
        const denied = await guard(request, true);
        if (denied) return denied;
        if (!hasNoQueryParameters(request)) return notificationAdministrationError('INVALID_REQUEST');
        const parsed = await dependencies.parseJson(request, createNotificationCommandCodec.currentSchema, { maxBytes: NOTIFICATION_ADMIN_JSON_MAX_BYTES });
        if (!parsed.ok) return notificationAdministrationError('INVALID_REQUEST');
        const command = parsed.value;
        return notificationResponse(await dependencies.backend.create(command.data.notificationId, command), adminNotificationCodec, request, 'create');
      } catch (error) { return projectFailure(error, request, 'create'); }
    },
    async edit(request: Request, id: string): Promise<Response> {
      try {
        const denied = await guard(request, true);
        if (denied) return denied;
        if (!notificationIdSchema.safeParse(id).success || !hasNoQueryParameters(request)) return notificationAdministrationError('INVALID_REQUEST');
        const parsed = await dependencies.parseJson(request, editNotificationCommandCodec.currentSchema, { maxBytes: NOTIFICATION_ADMIN_JSON_MAX_BYTES });
        if (!parsed.ok) return notificationAdministrationError('INVALID_REQUEST');
        return notificationResponse(await dependencies.backend.edit(id, parsed.value), adminNotificationCodec, request, 'edit');
      } catch (error) { return projectFailure(error, request, 'edit'); }
    },
    async remove(request: Request, id: string): Promise<Response> {
      try {
        const denied = await guard(request, true);
        if (denied) return denied;
        if (!notificationIdSchema.safeParse(id).success || !hasNoQueryParameters(request)) return notificationAdministrationError('INVALID_REQUEST');
        const parsed = await dependencies.parseJson(request, deleteNotificationCommandCodec.currentSchema, { maxBytes: 1024 });
        if (!parsed.ok) return notificationAdministrationError('INVALID_REQUEST');
        return notificationResponse(await dependencies.backend.remove(id, parsed.value), deleteNotificationResultCodec, request, 'remove');
      } catch (error) { return projectFailure(error, request, 'remove'); }
    },
  };
}
