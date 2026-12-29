import 'server-only';

import {
  NOTIFICATION_ERROR_HTTP_STATUS,
  adminAnnouncementPageCodec,
  adminAnnouncementQueryCodec,
  NOTIFICATION_ADMIN_RECIPIENT_SEARCH_LIMIT,
  adminMessageListCodec,
  adminSenderListCodec,
  pauseSenderCommandCodec,
  adminMessagePageCodec,
  adminMessageQueryCodec,
  adminNotificationSearchSchema,
  NOTIFICATION_SEND_RECIPIENT_LIMIT,
  notificationRecipientDirectoryCodec,
  notificationRecipientSearchCodec,
  notificationSendRequestCodec,
  notificationSendResultCodec,
  sendNotificationCommandCodec,
  retractNotificationsCommandCodec,
  retractNotificationsRequestCodec,
  retractNotificationsResultCodec,
  adminNotificationCodec,
  deleteNotificationCommandCodec,
  deleteNotificationResultCodec,
  editNotificationCommandCodec,
  notificationErrorCodec,
  notificationIdSchema,
  notificationRecipientRoleSchema,
  decodeAdminAnnouncementQuery,
  decodeAdminMessageQuery,
  type AdminMessageFilter,
  type NotificationAdministrationBackend,
  type NotificationAdministrationOperation,
  type NotificationErrorCode,
  type NotificationRecipientRole,
  type NotificationSender,
  type NotificationRecipientDirectory,
  type NotificationRecipientSearch,
} from '@daoyuan/notifications/contracts';
import * as Effect from 'effect/Effect';
import type { z } from 'zod';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import { hasNoQueryParameters, hasNoRequestBody } from '@daoyuan/http/request-body';
import type { SchemaEnvelope, VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';

type Environment = Readonly<Record<string, string | undefined>>;

// Covers the bounded text fields even when JSON escapes each UTF-16 code unit,
// including the maximum poll/option structure, without changing other APIs.
const NOTIFICATION_ADMIN_JSON_MAX_BYTES = 1024 * 1024;

/** A person administration names: the profile behind a Discord account. */
export type NotificationPerson = Readonly<NotificationRecipientSearch['people'][number]>;

/** The delivery's profiles, which notifications know only by Discord account. */
export type NotificationPeopleDirectory = Readonly<{
  byDiscordIds(discordIds: readonly string[]): Promise<readonly NotificationPerson[]>;
  /** People whose name or username contains the text, best matches first. */
  search(text: string): Promise<readonly NotificationPerson[]>;
  /** Everyone currently holding the role who can receive notifications. */
  roleMembers(role: NotificationRecipientRole): Promise<readonly NotificationPerson[]>;
}>;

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
  outcome?: FailureOutcome;
  errorProjection: NotificationFailureMetadata & Readonly<{ kind: string }>;
}>;

/** The configured delivery's HTTP, access and observability mechanisms. */
export type NotificationAdministrationDependencies = Readonly<{
  environment: Environment;
  /** Disabled deliveries fail closed before reading anything else. */
  isEnabled(environment: Environment): boolean;
  /** The publisher ID of the administrator authorized for this request. */
  requireAccess(request: Request, environment: Environment): Promise<string>;
  /** The delivery's verdict on an access rejection; anything else is a storage failure. */
  classifyAccessFailure(error: unknown): 'UNAUTHENTICATED' | 'FORBIDDEN' | null;
  /**
   * The delivery's browser-write boundary, which reports a configuration no
   * write can pass. Null lets the write go on; otherwise the response built
   * with `errorResponse`, which hides a refused origin as a missing endpoint.
   */
  rejectMutation(
    request: Request,
    environment: Environment,
    operation: NotificationAdministrationFailureReport['operation'],
    errorResponse: (code: 'NOT_FOUND' | 'UNAVAILABLE') => Response,
  ): Response | null;
  parseJson<Value>(request: Request, schema: z.ZodType<Value>, options: Readonly<{ maxBytes: number }>): Promise<Readonly<{ ok: true; value: Value }> | Readonly<{ ok: false }>>;
  /** Encodes a validated JSON body with the given status and headers. */
  validatedJson(value: SchemaEnvelope<number, unknown>, init: Readonly<{ status?: number; headers: Readonly<Record<string, string>> }>): Response;
  /** Security headers every administration response carries. */
  securityHeaders: Readonly<Record<string, string>>;
  readFailureMetadata(error: unknown): NotificationFailureMetadata;
  /** Records the failure and returns the response to send. */
  reportFailure(request: Request, report: NotificationAdministrationFailureReport): Response;
  /** The signed-in administrator as a sender, read after access is confirmed. */
  readSender(publisherId: string): Promise<NotificationSender>;
  people: NotificationPeopleDirectory;
  backend: NotificationAdministrationBackend;
}>;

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
  const { environment, backend, people } = dependencies;
  const noStoreHeaders = { 'Cache-Control': 'private, no-store', ...dependencies.securityHeaders };

  function notificationAdministrationError(code: NotificationErrorCode): Response {
    return dependencies.validatedJson(
      notificationErrorCodec.encode({ code }), { status: NOTIFICATION_ERROR_HTTP_STATUS[code], headers: noStoreHeaders });
  }

  const invalidRequest = () => notificationAdministrationError('INVALID_REQUEST');

  /** An access rejection, or a storage failure reported with its classification and, as the cause, the original failure. */
  function projectFailure(
    error: unknown,
    request: Request,
    operation: NotificationAdministrationOperation,
    subject: NotificationFailureSubject,
  ): Response {
    const accessFailure = dependencies.classifyAccessFailure(error);
    if (accessFailure !== null) return notificationAdministrationError(accessFailure);
    return dependencies.reportFailure(request, {
      error: new Error('Notification administration storage failed', { cause: error }),
      operation: `notifications_${operation}`,
      response: notificationAdministrationError('UNAVAILABLE'),
      code: 'UNAVAILABLE',
      ...(subject.notificationId === undefined ? {} : { notificationId: subject.notificationId }),
      ...(subject.outcome === undefined ? {} : { outcome: subject.outcome }),
      errorProjection: {
        kind: 'NotificationStorageError',
        ...(subject.stage === undefined ? {} : { phase: subject.stage }),
        // A deeper phase recorded by the failing owner takes precedence.
        ...dependencies.readFailureMetadata(error),
      },
    });
  }

  /** The Worker returns only expected domain rejections as results and throws everything else. */
  function storedResponse(raw: unknown, codec: VersionedEnvelopeDecoder<unknown>): Response {
    const error = notificationErrorCodec.safeDecode(raw);
    if (error.success) return notificationAdministrationError(error.data.data.code);
    // An incompatible peer result throws here, after the RPC returned.
    return dependencies.validatedJson(codec.decode(raw), { headers: noStoreHeaders });
  }

  /** A Worker result decoded with its codec and answered in the browser's own shape. */
  function projectedResponse<Result>(
    raw: unknown,
    codec: VersionedEnvelopeDecoder<Result>,
    project: (result: Result) => Effect.Effect<SchemaEnvelope<number, unknown>, unknown>,
  ): Effect.Effect<Response, unknown> {
    return Effect.suspend(() => {
      const error = notificationErrorCodec.safeDecode(raw);
      if (error.success) return Effect.succeed(notificationAdministrationError(error.data.data.code));
      const result = codec.decode(raw).data;
      return Effect.map(project(result), (value) => dependencies.validatedJson(value, { headers: noStoreHeaders }));
    });
  }

  /** The accounts behind a search's recipient names, which the Worker cannot see. */
  const recipientsMatching = Effect.fn('notifications.recipients-matching')(function* (search: string) {
    if (search === '') return [];
    const matches = yield* portStep(() => people.search(search));
    return matches.slice(0, NOTIFICATION_ADMIN_RECIPIENT_SEARCH_LIMIT).map((person) => person.discordId);
  });

  const resolveSelection = Effect.fn('notifications.resolve-selection')(function* (filter: AdminMessageFilter) {
    return { ...filter, recipientDiscordIds: yield* recipientsMatching(filter.search) };
  });

  /** Zone flag, mutation Origin, then administrator access, before any input is read. */
  function execute(
    request: Request,
    operation: NotificationAdministrationOperation,
    run: (call: <Raw>(notificationId: string | undefined, rpc: () => Promise<Raw>) => Effect.Effect<Raw, unknown>, publisherId: string) => Effect.Effect<Response, unknown>,
  ): Promise<Response> {
    const mutation = !(['announcements', 'messages', 'recipients', 'senders', 'get'] as const).some((read) => read === operation);
    let stage: NotificationFailureStage | undefined;
    let notificationId: string | undefined;
    const subject = (): NotificationFailureSubject => ({
      ...(stage === undefined ? {} : { stage }),
      ...(notificationId === undefined ? {} : { notificationId }),
      ...(mutation
        ? { outcome: stage === 'notification_rpc' || stage === 'notification_result_decode' ? 'unknown' : 'not_submitted' }
        : {}),
    });
    function call<Raw>(id: string | undefined, rpc: () => Promise<Raw>): Effect.Effect<Raw, unknown> {
      return Effect.suspend(() => {
        notificationId = id;
        stage = 'notification_rpc';
        return Effect.tap(portStep(rpc), () => Effect.sync(() => { stage = 'notification_result_decode'; }));
      });
    }
    const handled = Effect.gen(function* () {
      if (!dependencies.isEnabled(environment)) return notificationAdministrationError('NOT_FOUND');
      if (mutation) {
        const denied = dependencies.rejectMutation(request, environment, `notifications_${operation}`, notificationAdministrationError);
        if (denied) return denied;
      }
      stage = 'notification_access';
      const publisherId = yield* portStep(() => dependencies.requireAccess(request, environment));
      stage = undefined;
      return yield* run(call, publisherId);
    });
    return runPromise(handled.pipe(
      // A throw from a decoder or a dependency is reported like a rejected call.
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync(() => projectFailure(error, request, operation, subject()))),
    ));
  }

  function readCommand<Value>(request: Request, schema: z.ZodType<Value>, maxBytes: number): Effect.Effect<Value | null, unknown> {
    if (!hasNoQueryParameters(request)) return Effect.succeed(null);
    return Effect.map(
      portStep(() => dependencies.parseJson(request, schema, { maxBytes })),
      (parsed) => parsed.ok ? parsed.value : null,
    );
  }

  const isNotificationId = (id: string) => notificationIdSchema.safeParse(id).success;

  /** A list's parameters, or null when the read carries a body. */
  function listParameters(request: Request): URLSearchParams | null {
    return hasNoRequestBody(request) ? new URL(request.url).searchParams : null;
  }

  return {
    announcements: (request: Request) => execute(request, 'announcements', (call) => Effect.gen(function* () {
      const parameters = listParameters(request);
      const query = parameters && decodeAdminAnnouncementQuery(parameters);
      if (!query) return invalidRequest();
      const command = adminAnnouncementQueryCodec.encode(query);
      return storedResponse(yield* call(undefined, () => backend.announcements(command)), adminAnnouncementPageCodec);
    })),
    messages: (request: Request) => execute(request, 'messages', (call) => Effect.gen(function* () {
      const parameters = listParameters(request);
      const listed = parameters && decodeAdminMessageQuery(parameters);
      if (!listed) return invalidRequest();
      const { cursor, ...filter } = listed;
      const query = adminMessageQueryCodec.encode({ ...yield* resolveSelection(filter), cursor });
      const raw = yield* call(undefined, () => backend.messages(query));
      return yield* projectedResponse(raw, adminMessagePageCodec, (page) => Effect.gen(function* () {
        const ids = [...new Set(page.items.flatMap((item) => item.recipientDiscordId === null ? [] : [item.recipientDiscordId]))];
        const profiles = new Map((yield* portStep(() => people.byDiscordIds(ids))).map((person) => [person.discordId, person]));
        return adminMessageListCodec.encode({
          ...page,
          items: page.items.map((item) => {
            const person = item.recipientDiscordId === null ? undefined : profiles.get(item.recipientDiscordId);
            return { ...item, recipient: person ? { publisherId: person.publisherId, displayName: person.displayName, username: person.username } : null };
          }),
        });
      }));
    })),
    /** The form reads its sender and roles once. Subsequent searches need only the matches. */
    recipients: (request: Request) => execute(request, 'recipients', (_, publisherId) => Effect.gen(function* () {
      const parameters = listParameters(request);
      if (!parameters || [...parameters.keys()].some((name) => name !== 'q') || parameters.size > 1) return invalidRequest();
      const parsed = adminNotificationSearchSchema.safeParse(parameters.get('q') ?? '');
      if (!parsed.success) return invalidRequest();
      const search = parsed.data;
      if (search !== '') {
        const found = yield* portStep(() => people.search(search));
        return dependencies.validatedJson(notificationRecipientSearchCodec.encode({
          people: found.slice(0, NOTIFICATION_ADMIN_RECIPIENT_SEARCH_LIMIT),
        }), { headers: noStoreHeaders });
      }
      const [roles, sender] = yield* Effect.all([
        Effect.forEach(notificationRecipientRoleSchema.options, (role) => (
          Effect.map(portStep(() => people.roleMembers(role)), (members) => [role, members.length] as const)
        ), { concurrency: 'unbounded' }),
        portStep(() => dependencies.readSender(publisherId)),
      ], { concurrency: 'unbounded' });
      return dependencies.validatedJson(notificationRecipientDirectoryCodec.encode({
        roles: Object.fromEntries(roles) as NotificationRecipientDirectory['roles'],
        sender,
      }), { headers: noStoreHeaders });
    })),
    /** One send from the form: everyone, picked people, or a role resolved to its members now. */
    send: (request: Request) => execute(request, 'send', (call, publisherId) => Effect.gen(function* () {
      const command = yield* readCommand(request, sendNotificationCommandCodec.currentSchema, NOTIFICATION_ADMIN_JSON_MAX_BYTES);
      if (!command) return invalidRequest();
      const { audience, ...content } = command.data;
      const recipients = audience.type === 'role' ? (yield* portStep(() => people.roleMembers(audience.role))).map((person) => person.discordId) : [];
      if (audience.type === 'role' && (recipients.length === 0 || recipients.length > NOTIFICATION_SEND_RECIPIENT_LIMIT)) return invalidRequest();
      const sender = yield* portStep(() => dependencies.readSender(publisherId));
      const send = notificationSendRequestCodec.encode({
        ...content,
        sender,
        audience: audience.type === 'role' ? { type: 'people', recipientDiscordIds: recipients } : audience,
      });
      return storedResponse(yield* call(content.batchId, () => backend.send(send)), notificationSendResultCodec);
    })),
    senders: (request: Request) => execute(request, 'senders', (call) => Effect.gen(function* () {
      if (!hasNoQueryParameters(request) || !hasNoRequestBody(request)) return invalidRequest();
      return storedResponse(yield* call(undefined, () => backend.senders()), adminSenderListCodec);
    })),
    /** Pauses or resumes one sender and answers with the updated list. */
    pauseSender: (request: Request) => execute(request, 'pause_sender', (call) => Effect.gen(function* () {
      const command = yield* readCommand(request, pauseSenderCommandCodec.currentSchema, 1024);
      if (!command) return invalidRequest();
      return storedResponse(yield* call(undefined, () => backend.pauseSender(command)), adminSenderListCodec);
    })),
    retract: (request: Request) => execute(request, 'retract', (call) => Effect.gen(function* () {
      const command = yield* readCommand(request, retractNotificationsCommandCodec.currentSchema, 16 * 1024);
      if (!command) return invalidRequest();
      const { target } = command.data;
      const rpc = retractNotificationsRequestCodec.encode({
        target: target.type === 'filter' ? { type: 'filter', filter: yield* resolveSelection(target.filter) } : target,
      });
      return storedResponse(yield* call(undefined, () => backend.retract(rpc)), retractNotificationsResultCodec);
    })),
    get: (request: Request, id: string) => execute(request, 'get', (call) => Effect.gen(function* () {
      if (!isNotificationId(id) || !hasNoQueryParameters(request) || !hasNoRequestBody(request)) return invalidRequest();
      return storedResponse(yield* call(id, () => backend.get(id)), adminNotificationCodec);
    })),
    edit: (request: Request, id: string) => execute(request, 'edit', (call) => Effect.gen(function* () {
      if (!isNotificationId(id)) return invalidRequest();
      const command = yield* readCommand(request, editNotificationCommandCodec.currentSchema, NOTIFICATION_ADMIN_JSON_MAX_BYTES);
      if (!command) return invalidRequest();
      return storedResponse(yield* call(id, () => backend.edit(id, command)), adminNotificationCodec);
    })),
    remove: (request: Request, id: string) => execute(request, 'remove', (call) => Effect.gen(function* () {
      if (!isNotificationId(id)) return invalidRequest();
      const command = yield* readCommand(request, deleteNotificationCommandCodec.currentSchema, 1024);
      if (!command) return invalidRequest();
      return storedResponse(yield* call(id, () => backend.remove(id, command)), deleteNotificationResultCodec);
    })),
  };
}
