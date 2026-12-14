import 'server-only';

import { WorkerEntrypoint } from 'cloudflare:workers';
import * as Effect from 'effect/Effect';
import { parseAuthOriginRuntimeConfigSchema, readAuthSessionRuntimeConfig, type AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK, readRequestSession } from '@daoyuan/auth/session/server';
import {
  NOTIFICATION_ERROR_HTTP_STATUS,
  NOTIFICATION_PATHS,
  NOTIFICATION_SHARED_FEED_NAME,
  NOTIFICATION_TICKET_PROTOCOL_PREFIX,
  notificationErrorCodec,
  notificationTicketCodec,
  type NotificationErrorCode,
} from '@daoyuan/notifications/contracts';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { logNotificationFailure } from './diagnostics';
import { NotificationFeed, notificationAccountKey } from './feed';
import { forwardFeedResult } from './feed-result';
import { CONNECT_ACCOUNT_HEADER, CONNECT_EXPIRES_HEADER, CONNECT_PROTOCOL_HEADER } from './socket-object';
import { issueNotificationTicket, verifyNotificationTicket } from './ticket';
import { NotificationUser } from './user';

export { NotificationFeed, NotificationUser };

export type NotificationWorkerEnvironment = Readonly<Record<string, unknown>> & Readonly<{
  NOTIFICATION_FEED: DurableObjectNamespace<NotificationFeed>;
  NOTIFICATION_USER: DurableObjectNamespace<NotificationUser>;
}>;

type Configuration = Readonly<{ session: AuthSessionRuntimeConfig; origin: string }>;

const NO_STORE = { 'Cache-Control': 'private, no-store' };

function errorResponse(code: NotificationErrorCode, failureId?: string): Response {
  return Response.json(notificationErrorCodec.encode({ code }), {
    status: NOTIFICATION_ERROR_HTTP_STATUS[code],
    headers: { ...NO_STORE, ...(failureId === undefined ? {} : { 'X-DaoYuan-Failure-Id': failureId }) },
  });
}

let configuration: Configuration | undefined;

/** Bindings are fixed for an isolate's life, so each one validates them once. */
function readConfiguration(environment: NotificationWorkerEnvironment): Configuration {
  if (configuration) return configuration;
  const variables = environment as Readonly<Record<string, string | undefined>>;
  const { config: origin } = parseAuthOriginRuntimeConfigSchema(variables);
  if (!origin) throw new Error('Notification origin configuration is invalid');
  configuration = { session: readAuthSessionRuntimeConfig(variables), origin: origin.authOrigin };
  return configuration;
}

const readCookieIdentity = Effect.fn('notifications.read-cookie-identity')(function* (
  request: Request,
  environment: NotificationWorkerEnvironment,
  config: Configuration,
) {
  const session = yield* portStep(() => (
    readRequestSession(request, config.session, new Date(), AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK)
  ));
  if (!session) return null;
  return {
    account: notificationAccountKey(environment, session.session.id),
    expiresAt: session.session.expiresAt * 1_000,
  };
});

function readTicketProtocol(request: Request): string | null {
  const protocols = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map((value) => value.trim()) ?? [];
  const ticket = protocols.find((value) => value.startsWith(NOTIFICATION_TICKET_PROTOCOL_PREFIX));
  return ticket?.slice(NOTIFICATION_TICKET_PROTOCOL_PREFIX.length) ?? null;
}

const connectSocket = Effect.fn('notifications.connect-socket')(function* (
  request: Request,
  environment: NotificationWorkerEnvironment,
  channel: 'feed' | 'user',
) {
  if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return new Response(null, { status: 426, headers: NO_STORE });
  }
  const config = readConfiguration(environment);
  if (request.headers.get('Origin') !== config.origin) return new Response(null, { status: 403, headers: NO_STORE });
  const ticket = readTicketProtocol(request);
  const identity = ticket === null
    ? yield* readCookieIdentity(request, environment, config)
    : yield* verifyNotificationTicket(ticket, config.session.sessionSecret, Date.now());
  if (!identity) return new Response(null, { status: 401, headers: NO_STORE });
  const stub = channel === 'feed'
    ? feedOf(environment)
    : environment.NOTIFICATION_USER.get(environment.NOTIFICATION_USER.idFromString(identity.account));
  return yield* portStep(() => stub.fetch(new Request('https://notifications.internal/connect', {
    headers: {
      Upgrade: 'websocket',
      [CONNECT_ACCOUNT_HEADER]: identity.account,
      [CONNECT_EXPIRES_HEADER]: String(identity.expiresAt),
      ...(ticket === null ? {} : { [CONNECT_PROTOCOL_HEADER]: 'ticket' }),
    },
  })));
});

const issueTicket = Effect.fn('notifications.issue-ticket')(function* (
  request: Request,
  environment: NotificationWorkerEnvironment,
) {
  if (request.method !== 'POST') return errorResponse('INVALID_REQUEST');
  const config = readConfiguration(environment);
  if (request.headers.get('Origin') !== config.origin) return errorResponse('FORBIDDEN');
  const identity = yield* readCookieIdentity(request, environment, config);
  if (!identity) return errorResponse('UNAUTHENTICATED');
  const ticket = yield* portStep(() => issueNotificationTicket(identity, config.session.sessionSecret, Date.now()));
  return Response.json(notificationTicketCodec.encode({ ticket }), { headers: NO_STORE });
});

function routeNotificationRequest(
  request: Request,
  environment: NotificationWorkerEnvironment,
  pathname: string,
): Effect.Effect<Response, unknown> | null {
  if (pathname === NOTIFICATION_PATHS.feed) return connectSocket(request, environment, 'feed');
  if (pathname === NOTIFICATION_PATHS.user) return connectSocket(request, environment, 'user');
  if (pathname === NOTIFICATION_PATHS.ticket) return issueTicket(request, environment);
  return null;
}

/** Browser entry at the main origin. Only upgrades and tickets reach it; socket frames do not. */
export function handleNotificationRequest(request: Request, environment: NotificationWorkerEnvironment): Promise<Response> {
  const { pathname } = new URL(request.url);
  const routed = routeNotificationRequest(request, environment, pathname);
  if (routed === null) return Promise.resolve(new Response(null, { status: 404, headers: NO_STORE }));
  return runPromise(routed.pipe(
    // A configuration throw is as unavailable as a failed session read.
    Effect.catchDefect(Effect.fail),
    Effect.catch((error) => Effect.sync(() => errorResponse(
      'UNAVAILABLE',
      logNotificationFailure(pathname === NOTIFICATION_PATHS.ticket ? 'ticket' : 'connect', error),
    ))),
  ));
}

function feedOf(environment: NotificationWorkerEnvironment) {
  return environment.NOTIFICATION_FEED.getByName(NOTIFICATION_SHARED_FEED_NAME);
}

/**
 * Workshop's service binding: the only write path, and it hides the Durable Object
 * topology. Every prototype member is callable over RPC, even a `private` one, so a
 * getter here would hand callers the stub and with it the unauthenticated connect path.
 */
export class NotificationAdministration extends WorkerEntrypoint<NotificationWorkerEnvironment> {
  /** The shipped page-numbered list, kept for Workshop deployments that still call it. */
  list(page: number): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminList(page)); }
  announcements(query: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminAnnouncements(query)); }
  messages(query: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminMessages(query)); }
  send(request: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminSend(request)); }
  retract(request: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminRetract(request)); }
  senders(): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminSenders()); }
  pauseSender(command: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminPauseSender(command)); }
  get(id: string): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminGet(id)); }
  /** The shipped single-notice create, kept for Workshop deployments that still call it; it records no sender. */
  create(command: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminCreate(command)); }
  edit(id: string, command: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminEdit(id, command)); }
  remove(id: string, command: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminRemove(id, command)); }
}
