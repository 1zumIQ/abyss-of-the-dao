import 'server-only';

import {
  NOTIFICATION_ERROR_HTTP_STATUS,
  adminAnnouncementPageCodec,
  adminAnnouncementQueryCodec,
  adminAnnouncementQuerySchema,
  NOTIFICATION_ADMIN_RECIPIENT_SEARCH_LIMIT,
  adminMessageFilterSchema,
  adminMessageListCodec,
  adminSenderListCodec,
  pauseSenderCommandCodec,
  adminMessagePageCodec,
  adminMessageQueryCodec,
  adminMessageQuerySchema,
  NOTIFICATION_ADMIN_SEARCH_MAX_CHARS,
  NOTIFICATION_SEND_RECIPIENT_LIMIT,
  notificationRecipientDirectoryCodec,
  notificationSendRequestCodec,
  notificationSendResultCodec,
  sendNotificationCommandCodec,
  retractNotificationsCommandCodec,
  retractNotificationsRequestCodec,
  retractNotificationsResultCodec,
  adminNotificationCodec,
  createNotificationCommandCodec,
  deleteNotificationCommandCodec,
  deleteNotificationResultCodec,
  editNotificationCommandCodec,
  notificationErrorCodec,
  notificationIdSchema,
  parseAdminNotificationCursor,
  type AdminMessageFilter,
  type AdminNotificationCursor,
  type NotificationErrorCode,
  type NotificationRecipientRole,
  type NotificationSender,
} from '@daoyuan/notifications/contracts';
import type { z } from 'zod';

type Environment = Readonly<Record<string, string | undefined>>;

// Covers the bounded text fields even when JSON escapes each UTF-16 code unit,
// including the maximum poll/option structure, without changing other APIs.
const NOTIFICATION_ADMIN_JSON_MAX_BYTES = 1024 * 1024;

/** The Worker's administration entrypoint; every argument and result is a versioned envelope. */
export type NotificationAdministrationBackend = Readonly<{
  announcements(query: unknown): Promise<unknown>;
  messages(query: unknown): Promise<unknown>;
  get(id: string): Promise<unknown>;
  send(request: unknown): Promise<unknown>;
  retract(request: unknown): Promise<unknown>;
  senders(): Promise<unknown>;
  pauseSender(command: unknown): Promise<unknown>;
  edit(id: string, command: unknown): Promise<unknown>;
  remove(id: string, command: unknown): Promise<unknown>;
}>;

export type NotificationAdministrationOperation = 'announcements' | 'messages' | 'recipients' | 'senders' | 'get' | 'create' | 'send' | 'edit' | 'remove' | 'retract' | 'pause_sender';

/** A person administration names: the profile behind a Discord account. */
export type NotificationPerson = Readonly<{ discordId: string; publisherId: string; displayName: string; username: string }>;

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
  /** The signed-in administrator as a sender, read after access is confirmed. */
  readSender(request: Request, environment: Environment): Promise<NotificationSender>;
  people: NotificationPeopleDirectory;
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
  const { environment, backend, people } = dependencies;
  const noStoreHeaders = { 'Cache-Control': 'private, no-store', ...dependencies.securityHeaders };

  function notificationAdministrationError(code: NotificationErrorCode): Response {
    return dependencies.json(notificationErrorCodec.currentSchema,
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
  function storedResponse(raw: unknown, codec: StoredResultCodec): Response {
    const error = notificationErrorCodec.safeDecode(raw);
    if (error.success) return notificationAdministrationError(error.data.data.code);
    // An incompatible peer result throws here, after the RPC returned.
    return dependencies.json(codec.currentSchema, codec.decode(raw), { headers: noStoreHeaders });
  }

  /** A Worker result decoded with its codec and answered in the browser's own shape. */
  function projectedResponse<Result, Value>(
    raw: unknown,
    codec: Readonly<{ decode(value: unknown): Readonly<{ data: Result }> }>,
    schema: z.ZodType<Value>,
    project: (result: Result) => Value | Promise<Value>,
  ): Promise<Response> | Response {
    const error = notificationErrorCodec.safeDecode(raw);
    if (error.success) return notificationAdministrationError(error.data.data.code);
    const result = codec.decode(raw).data;
    return Promise.resolve(project(result)).then((value) => dependencies.json(schema, value, { headers: noStoreHeaders }));
  }

  /** The accounts behind a search's recipient names, which the Worker cannot see. */
  async function recipientsMatching(search: string): Promise<string[]> {
    if (search === '') return [];
    const matches = await people.search(search);
    return matches.slice(0, NOTIFICATION_ADMIN_RECIPIENT_SEARCH_LIMIT).map((person) => person.discordId);
  }

  async function resolveSelection(filter: AdminMessageFilter) {
    return { ...filter, recipientDiscordIds: await recipientsMatching(filter.search) };
  }

  /** Zone flag, mutation Origin, then administrator access, before any input is read. */
  async function execute(
    request: Request,
    operation: NotificationAdministrationOperation,
    run: (call: <Raw>(notificationId: string | undefined, rpc: () => Promise<Raw>) => Promise<Raw>) => Promise<Response>,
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
    try {
      if (!dependencies.isEnabled(environment)) return notificationAdministrationError('NOT_FOUND');
      if (mutation) {
        const boundary = dependencies.evaluateMutation(request, environment);
        if (!boundary.ok) return notificationAdministrationError(boundary.reason === 'CONFIGURATION_INVALID' ? 'UNAVAILABLE' : 'NOT_FOUND');
      }
      stage = 'notification_access';
      await dependencies.requireAccess(request, environment);
      stage = undefined;
      return await run(async (id, rpc) => {
        notificationId = id;
        stage = 'notification_rpc';
        const raw = await rpc();
        stage = 'notification_result_decode';
        return raw;
      });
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

  /** A list query: only the named parameters, each at most once, and no body. */
  function readListQuery(request: Request, names: readonly string[]): Readonly<Record<string, string>> | null {
    const search = new URL(request.url).searchParams;
    if (!hasNoRequestBody(request) || [...search.keys()].some((key) => !names.includes(key) || search.getAll(key).length > 1)) return null;
    return Object.fromEntries(search);
  }

  function readCursor(raw: string | undefined): AdminNotificationCursor | null | undefined {
    return raw === undefined ? null : parseAdminNotificationCursor(raw) ?? undefined;
  }

  return {
    announcements: (request: Request) => execute(request, 'announcements', async (call) => {
      const parameters = readListQuery(request, ['q', 'polls', 'cursor']);
      const cursor = readCursor(parameters?.cursor);
      const query = parameters && cursor !== undefined
        ? adminAnnouncementQuerySchema.safeParse({ search: parameters.q ?? '', polls: parameters.polls ?? 'all', cursor })
        : null;
      if (!query?.success) return invalidRequest();
      const command = adminAnnouncementQueryCodec.encode(query.data);
      return storedResponse(await call(undefined, () => backend.announcements(command)), adminAnnouncementPageCodec);
    }),
    messages: (request: Request) => execute(request, 'messages', async (call) => {
      const parameters = readListQuery(request, ['q', 'sender', 'sent', 'read', 'cursor']);
      const cursor = readCursor(parameters?.cursor);
      const filter = parameters && cursor !== undefined
        ? adminMessageFilterSchema.safeParse({
          search: parameters.q ?? '',
          sender: parameters.sender ?? null,
          sent: parameters.sent ?? 'all',
          read: parameters.read ?? 'any',
        })
        : null;
      if (!filter?.success) return invalidRequest();
      const query = adminMessageQueryCodec.encode(adminMessageQuerySchema.parse({ ...await resolveSelection(filter.data), cursor }));
      const raw = await call(undefined, () => backend.messages(query));
      return projectedResponse(raw, adminMessagePageCodec, adminMessageListCodec.currentSchema, async (page) => {
        const ids = [...new Set(page.items.flatMap((item) => item.recipientDiscordId === null ? [] : [item.recipientDiscordId]))];
        const profiles = new Map((await people.byDiscordIds(ids)).map((person) => [person.discordId, person]));
        return adminMessageListCodec.encode({
          ...page,
          items: page.items.map((item) => {
            const person = item.recipientDiscordId === null ? undefined : profiles.get(item.recipientDiscordId);
            return { ...item, recipient: person ? { publisherId: person.publisherId, displayName: person.displayName, username: person.username } : null };
          }),
        });
      });
    }),
    /** People to address by name or @username, each role's size, and who the form sends as. */
    recipients: (request: Request) => execute(request, 'recipients', async () => {
      const parameters = readListQuery(request, ['q']);
      const search = parameters?.q?.trim() ?? '';
      if (!parameters || search.length > NOTIFICATION_ADMIN_SEARCH_MAX_CHARS) return invalidRequest();
      const [found, moderators, admins, sender] = await Promise.all([
        search === '' ? [] : people.search(search),
        people.roleMembers('moderator'),
        people.roleMembers('admin'),
        dependencies.readSender(request, environment),
      ]);
      return dependencies.json(notificationRecipientDirectoryCodec.currentSchema, notificationRecipientDirectoryCodec.encode({
        people: found.slice(0, NOTIFICATION_ADMIN_RECIPIENT_SEARCH_LIMIT),
        roles: { moderator: moderators.length, admin: admins.length },
        sender,
      }), { headers: noStoreHeaders });
    }),
    /** One send from the form: everyone, picked people, or a role resolved to its members now. */
    send: (request: Request) => execute(request, 'send', async (call) => {
      const command = await readCommand(request, sendNotificationCommandCodec.currentSchema, NOTIFICATION_ADMIN_JSON_MAX_BYTES);
      if (!command) return invalidRequest();
      const { audience, ...content } = command.data;
      const recipients = audience.type === 'role' ? (await people.roleMembers(audience.role)).map((person) => person.discordId) : [];
      if (audience.type === 'role' && (recipients.length === 0 || recipients.length > NOTIFICATION_SEND_RECIPIENT_LIMIT)) return invalidRequest();
      const sender = await dependencies.readSender(request, environment);
      const send = notificationSendRequestCodec.encode({
        ...content,
        sender,
        audience: audience.type === 'role' ? { type: 'people', recipientDiscordIds: recipients } : audience,
      });
      return storedResponse(await call(content.batchId, () => backend.send(send)), notificationSendResultCodec);
    }),
    senders: (request: Request) => execute(request, 'senders', async (call) => {
      if (!readListQuery(request, [])) return invalidRequest();
      return storedResponse(await call(undefined, () => backend.senders()), adminSenderListCodec);
    }),
    /** Pauses or resumes one sender and answers with the updated list. */
    pauseSender: (request: Request) => execute(request, 'pause_sender', async (call) => {
      const command = await readCommand(request, pauseSenderCommandCodec.currentSchema, 1024);
      if (!command) return invalidRequest();
      return storedResponse(await call(undefined, () => backend.pauseSender(command)), adminSenderListCodec);
    }),
    retract: (request: Request) => execute(request, 'retract', async (call) => {
      const command = await readCommand(request, retractNotificationsCommandCodec.currentSchema, 16 * 1024);
      if (!command) return invalidRequest();
      const { target } = command.data;
      const rpc = retractNotificationsRequestCodec.encode({
        target: target.type === 'filter' ? { type: 'filter', filter: await resolveSelection(target.filter) } : target,
      });
      return storedResponse(await call(undefined, () => backend.retract(rpc)), retractNotificationsResultCodec);
    }),
    get: (request: Request, id: string) => execute(request, 'get', async (call) => {
      if (!isNotificationId(id) || !hasNoQueryParameters(request) || !hasNoRequestBody(request)) return invalidRequest();
      return storedResponse(await call(id, () => backend.get(id)), adminNotificationCodec);
    }),
    /** The shipped single-notice publish, sent as a one-recipient batch under its own ID. */
    create: (request: Request) => execute(request, 'create', async (call) => {
      const command = await readCommand(request, createNotificationCommandCodec.currentSchema, NOTIFICATION_ADMIN_JSON_MAX_BYTES);
      if (!command) return invalidRequest();
      const { notificationId, audience, ...content } = command.data;
      const sender = await dependencies.readSender(request, environment);
      const send = notificationSendRequestCodec.encode({
        ...content,
        batchId: notificationId,
        sender,
        audience: audience.type === 'global' ? audience : { type: 'people', recipientDiscordIds: [audience.recipientDiscordId] },
      });
      const raw = await call(notificationId, () => backend.send(send));
      return projectedResponse(raw, notificationSendResultCodec, adminNotificationCodec.currentSchema, (result) => adminNotificationCodec.encode(result.first));
    }),
    edit: (request: Request, id: string) => execute(request, 'edit', async (call) => {
      if (!isNotificationId(id)) return invalidRequest();
      const command = await readCommand(request, editNotificationCommandCodec.currentSchema, NOTIFICATION_ADMIN_JSON_MAX_BYTES);
      if (!command) return invalidRequest();
      return storedResponse(await call(id, () => backend.edit(id, command)), adminNotificationCodec);
    }),
    remove: (request: Request, id: string) => execute(request, 'remove', async (call) => {
      if (!isNotificationId(id)) return invalidRequest();
      const command = await readCommand(request, deleteNotificationCommandCodec.currentSchema, 1024);
      if (!command) return invalidRequest();
      return storedResponse(await call(id, () => backend.remove(id, command)), deleteNotificationResultCodec);
    }),
  };
}
