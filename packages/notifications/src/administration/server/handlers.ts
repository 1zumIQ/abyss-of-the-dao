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

export type NotificationAdministrationOperation = 'list' | 'get' | 'create' | 'edit' | 'remove';

/** Safe classification facts the configured delivery reads from a failure. */
export type NotificationFailureMetadata = Readonly<{
  classification?: string;
  code?: string;
  retryable?: boolean;
  phase?: string;
  durationMs?: number;
}>;

/** A storage failure with its classification and, as the cause, the original failure. */
export type NotificationAdministrationFailureReport = Readonly<{
  error: Error;
  operation: `notifications_${NotificationAdministrationOperation}`;
  response: Response;
  code: NotificationErrorCode;
  notificationId?: string;
  /** Only mutations carry one: a failed or unreadable RPC may still have written. */
  outcome?: 'unknown' | 'not_submitted';
  errorProjection: NotificationFailureMetadata & Readonly<{ kind: string }>;
}>;

/** The configured delivery's HTTP, access and observability mechanisms. */
export type NotificationAdministrationDependencies = Readonly<{
  environment: Environment;
  /** Disabled deliveries fail closed before reading anything else. */
  isEnabled(environment: Environment): boolean;
  requireAccess(request: Request, environment: Environment): Promise<void>;
  /** The delivery's verdict on an access rejection; anything else is a storage failure. */
  classifyAccessFailure(error: unknown): 'UNAUTHENTICATED' | 'FORBIDDEN' | null;
  evaluateMutation(request: Request, environment: Environment): Readonly<{ ok: true }> | Readonly<{ ok: false; reason: string }>;
  parseJson<Value>(request: Request, schema: z.ZodType<Value>, options: Readonly<{ maxBytes: number }>): Promise<Readonly<{ ok: true; value: Value }> | Readonly<{ ok: false }>>;
  /** Encodes a validated JSON body with the given status and headers. */
  json<Value>(schema: z.ZodType<Value>, value: Value, init: Readonly<{ status?: number; headers: Readonly<Record<string, string>> }>): Response;
  /** Security headers every administration response carries. */
  securityHeaders: Readonly<Record<string, string>>;
  readFailureMetadata(error: unknown): NotificationFailureMetadata;
  /** Records the failure and returns the response to send. */
  reportFailure(request: Request, report: NotificationAdministrationFailureReport): Response;
  backend: NotificationAdministrationBackend;
}>;

function hasNoQueryParameters(request: Request): boolean {
  return [...new URL(request.url).searchParams].length === 0;
}
function hasNoRequestBody(request: Request): boolean {
  const length = request.headers.get('content-length');
  return request.body === null && !request.headers.has('transfer-encoding') && (length === null || /^\s*0\s*$/u.test(length));
}

type StoredResultCodec = Readonly<{ currentSchema: z.ZodType; decode(value: unknown): unknown }>;

/** The administration step that was running; native RPC spans time the call itself. */
type NotificationFailureStage = 'notification_access' | 'notification_rpc' | 'notification_result_decode';

/** What a failure report knows about the administered notification and its write. */
type NotificationFailureSubject = Readonly<{
  stage?: NotificationFailureStage;
  notificationId?: string;
  outcome?: NotificationAdministrationFailureReport['outcome'];
}>;

/** One owning HTTP adapter for notification administration; no domain service chain. */
export function createNotificationAdministrationHandlers(dependencies: NotificationAdministrationDependencies) {
  const { environment, backend } = dependencies;
  const noStoreHeaders = { 'Cache-Control': 'private, no-store', ...dependencies.securityHeaders };

  function notificationAdministrationError(code: NotificationErrorCode): Response {
    return dependencies.json(notificationErrorCodec.currentSchema,
      notificationErrorCodec.encode({ code }), { status: NOTIFICATION_ERROR_HTTP_STATUS[code], headers: noStoreHeaders });
  }

  const invalidRequest = () => notificationAdministrationError('INVALID_REQUEST');

  /** Reports a storage failure with its classification and, as the cause, the original failure. */
  function reportStorageFailure(
    request: Request,
    operation: NotificationAdministrationOperation,
    code: NotificationErrorCode,
    errorProjection: NotificationAdministrationFailureReport['errorProjection'],
    subject: NotificationFailureSubject,
    cause?: unknown,
  ): Response {
    return dependencies.reportFailure(request, {
      error: new Error('Notification administration storage failed', cause === undefined ? undefined : { cause }),
      operation: `notifications_${operation}`,
      response: notificationAdministrationError(code),
      code,
      ...(subject.notificationId === undefined ? {} : { notificationId: subject.notificationId }),
      ...(subject.outcome === undefined ? {} : { outcome: subject.outcome }),
      errorProjection,
    });
  }

  function projectFailure(
    error: unknown,
    request: Request,
    operation: NotificationAdministrationOperation,
    subject: NotificationFailureSubject,
  ): Response {
    const accessFailure = dependencies.classifyAccessFailure(error);
    if (accessFailure !== null) return notificationAdministrationError(accessFailure);
    return reportStorageFailure(request, operation, 'UNAVAILABLE', {
      kind: 'NotificationStorageError',
      ...(subject.stage === undefined ? {} : { phase: subject.stage }),
      // A deeper phase recorded by the failing owner takes precedence.
      ...dependencies.readFailureMetadata(error),
    }, subject, error);
  }

  function storedResponse(
    raw: unknown,
    codec: StoredResultCodec,
    request: Request,
    operation: NotificationAdministrationOperation,
    subject: NotificationFailureSubject,
  ): Response {
    const error = notificationErrorCodec.safeDecode(raw);
    if (!error.success) {
      // An incompatible peer result throws here, after the RPC returned.
      return dependencies.json(codec.currentSchema, codec.decode(raw), { headers: noStoreHeaders });
    }
    const code = error.data.data.code;
    // Domain rejections are expected; storage-reported 5xx outcomes are failures.
    // The peer's result carries only its code; its own diagnostics stay in Wiki records.
    return NOTIFICATION_ERROR_HTTP_STATUS[code] < 500
      ? notificationAdministrationError(code)
      : reportStorageFailure(
          request, operation, code, { kind: 'NotificationStorageResult', code }, subject,
        );
  }

  /** Zone flag, mutation Origin, then administrator access, before any input is read. */
  async function execute(
    request: Request,
    operation: NotificationAdministrationOperation,
    run: (
      call: <Raw>(notificationId: string | undefined, rpc: () => Promise<Raw>) => Promise<Raw>,
      respond: (raw: unknown, codec: StoredResultCodec) => Response,
    ) => Promise<Response>,
  ): Promise<Response> {
    const mutation = operation !== 'list' && operation !== 'get';
    let stage: NotificationFailureStage | undefined;
    let notificationId: string | undefined;
    const subject = (): NotificationFailureSubject => ({
      ...(stage === undefined ? {} : { stage }),
      ...(notificationId === undefined ? {} : { notificationId }),
      ...(mutation
        ? { outcome: stage === 'notification_rpc' || stage === 'notification_result_decode' ? 'unknown' : 'not_submitted' }
        : {}),
    });
    try {
      if (!dependencies.isEnabled(environment)) return notificationAdministrationError('NOT_FOUND');
      if (mutation) {
        const boundary = dependencies.evaluateMutation(request, environment);
        if (!boundary.ok) return notificationAdministrationError(boundary.reason === 'CONFIGURATION_INVALID' ? 'UNAVAILABLE' : 'NOT_FOUND');
      }
      stage = 'notification_access';
      await dependencies.requireAccess(request, environment);
      stage = undefined;
      return await run(
        async (id, rpc) => {
          notificationId = id;
          stage = 'notification_rpc';
          const raw = await rpc();
          stage = 'notification_result_decode';
          return raw;
        },
        (raw, codec) => storedResponse(raw, codec, request, operation, subject()),
      );
    } catch (error) {
      return projectFailure(error, request, operation, subject());
    }
  }

  async function readCommand<Value>(request: Request, schema: z.ZodType<Value>, maxBytes: number): Promise<Value | null> {
    if (!hasNoQueryParameters(request)) return null;
    const parsed = await dependencies.parseJson(request, schema, { maxBytes });
    return parsed.ok ? parsed.value : null;
  }

  const isNotificationId = (id: string) => notificationIdSchema.safeParse(id).success;

  return {
    list: (request: Request) => execute(request, 'list', async (call, respond) => {
      const search = new URL(request.url).searchParams;
      if (!hasNoRequestBody(request) || search.getAll('page').length > 1 || [...search.keys()].some((key) => key !== 'page')) return invalidRequest();
      const query = notificationListQuerySchema.safeParse({ page: search.get('page') ?? undefined });
      if (!query.success) return invalidRequest();
      return respond(await call(undefined, () => backend.list(query.data.page)), adminNotificationListCodec);
    }),
    get: (request: Request, id: string) => execute(request, 'get', async (call, respond) => {
      if (!isNotificationId(id) || !hasNoQueryParameters(request) || !hasNoRequestBody(request)) return invalidRequest();
      return respond(await call(id, () => backend.get(id)), adminNotificationCodec);
    }),
    create: (request: Request) => execute(request, 'create', async (call, respond) => {
      const command = await readCommand(request, createNotificationCommandCodec.currentSchema, NOTIFICATION_ADMIN_JSON_MAX_BYTES);
      if (!command) return invalidRequest();
      const notificationId = command.data.notificationId;
      return respond(await call(notificationId, () => backend.create(notificationId, command)), adminNotificationCodec);
    }),
    edit: (request: Request, id: string) => execute(request, 'edit', async (call, respond) => {
      if (!isNotificationId(id)) return invalidRequest();
      const command = await readCommand(request, editNotificationCommandCodec.currentSchema, NOTIFICATION_ADMIN_JSON_MAX_BYTES);
      if (!command) return invalidRequest();
      return respond(await call(id, () => backend.edit(id, command)), adminNotificationCodec);
    }),
    remove: (request: Request, id: string) => execute(request, 'remove', async (call, respond) => {
      if (!isNotificationId(id)) return invalidRequest();
      const command = await readCommand(request, deleteNotificationCommandCodec.currentSchema, 1024);
      if (!command) return invalidRequest();
      return respond(await call(id, () => backend.remove(id, command)), deleteNotificationResultCodec);
    }),
  };
}
