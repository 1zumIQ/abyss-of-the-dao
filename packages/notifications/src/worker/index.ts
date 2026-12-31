import 'server-only';

import { WorkerEntrypoint } from 'cloudflare:workers';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { parseAuthOriginRuntimeConfigSchema, parseAuthSessionRuntimeConfigSchema, type AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK, readRequestSession } from '@daoyuan/auth/session/server';
import {
  NOTIFICATION_ERROR_HTTP_STATUS,
  NOTIFICATION_PATHS,
  NOTIFICATION_SHARED_FEED_NAME,
  NOTIFICATION_TICKET_PROTOCOL_PREFIX,
  notificationErrorCodec,
  notificationTicketCodec,
  type NotificationAdministrationBackend,
  type NotificationErrorCode,
} from '@daoyuan/notifications/contracts';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import { failureIdHeaderEntries, readRayIdHeader } from '@daoyuan/monitoring/failure-reference';

import { logNotificationFailure, type NotificationSocketChannel } from './diagnostics';
import { NotificationFeed, notificationAccountKey } from './feed';
import { forwardFeedResult } from './feed-result';
import { CONNECT_ACCOUNT_HEADER, CONNECT_EXPIRES_HEADER, CONNECT_PROTOCOL_HEADER, CONNECT_RAY_HEADER } from './socket-object';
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
    headers: { ...NO_STORE, ...failureIdHeaderEntries(failureId) },
  });
}

/** Names the variables only; a value may be a secret. */
class NotificationConfigurationInvalid extends Data.TaggedError('NotificationConfigurationInvalid')<{
  readonly reason: 'origin-invalid' | 'session-invalid';
  readonly invalidVariables: readonly string[];
}> {}

let configuration: Configuration | undefined;

/** Bindings are fixed for an isolate's life, so each one validates them once. */
const readConfiguration = Effect.fnUntraced(function* (environment: NotificationWorkerEnvironment) {
  if (configuration) return configuration;
  const variables = environment as Readonly<Record<string, string | undefined>>;
  const origin = parseAuthOriginRuntimeConfigSchema(variables);
  if (!origin.config) {
    return yield* new NotificationConfigurationInvalid({ reason: 'origin-invalid', invalidVariables: origin.invalidVariables });
  }
  const session = parseAuthSessionRuntimeConfigSchema(variables);
  if (!session.config) {
    return yield* new NotificationConfigurationInvalid({ reason: 'session-invalid', invalidVariables: session.invalidVariables });
  }
  configuration = { session: session.config, origin: origin.config.authOrigin };
  return configuration;
}, withFailurePhase('notification_configuration_read'));

/** What a failure record says about its request; the account joins once a session or ticket named it. */
type GatewayRequest = {
  readonly operation: 'connect' | 'ticket';
  readonly channel?: NotificationSocketChannel;
  readonly rayId: string | undefined;
  account?: string;
};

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
}, withFailurePhase('notification_session_read'));

function readTicketProtocol(request: Request): string | null {
  const protocols = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map((value) => value.trim()) ?? [];
  const ticket = protocols.find((value) => value.startsWith(NOTIFICATION_TICKET_PROTOCOL_PREFIX));
  return ticket?.slice(NOTIFICATION_TICKET_PROTOCOL_PREFIX.length) ?? null;
}

const connectSocket = Effect.fn('notifications.connect-socket')(function* (
  request: Request,
  environment: NotificationWorkerEnvironment,
  channel: NotificationSocketChannel,
  gateway: GatewayRequest,
) {
  if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return new Response(null, { status: 426, headers: NO_STORE });
  }
  const config = yield* readConfiguration(environment);
  if (request.headers.get('Origin') !== config.origin) return new Response(null, { status: 403, headers: NO_STORE });
  const ticket = readTicketProtocol(request);
  const identity = ticket === null
    ? yield* readCookieIdentity(request, environment, config)
    : yield* verifyNotificationTicket(ticket, config.session.sessionSecret, Date.now());
  if (!identity) return new Response(null, { status: 401, headers: NO_STORE });
  gateway.account = identity.account;
  return yield* portStep(() => {
    const stub = channel === 'feed'
      ? feedOf(environment)
      : environment.NOTIFICATION_USER.get(environment.NOTIFICATION_USER.idFromString(identity.account));
    return stub.fetch(new Request('https://notifications.internal/connect', {
      headers: {
        Upgrade: 'websocket',
        [CONNECT_ACCOUNT_HEADER]: identity.account,
        [CONNECT_EXPIRES_HEADER]: String(identity.expiresAt),
        ...(gateway.rayId === undefined ? {} : { [CONNECT_RAY_HEADER]: gateway.rayId }),
        ...(ticket === null ? {} : { [CONNECT_PROTOCOL_HEADER]: 'ticket' }),
      },
    }));
  }).pipe(withFailurePhase('notification_socket_accept'));
});

const issueTicket = Effect.fn('notifications.issue-ticket')(function* (
  request: Request,
  environment: NotificationWorkerEnvironment,
  gateway: GatewayRequest,
) {
  if (request.method !== 'POST') return errorResponse('INVALID_REQUEST');
  const config = yield* readConfiguration(environment);
  if (request.headers.get('Origin') !== config.origin) return errorResponse('FORBIDDEN');
  const identity = yield* readCookieIdentity(request, environment, config);
  if (!identity) return errorResponse('UNAUTHENTICATED');
  gateway.account = identity.account;
  const ticket = yield* portStep(() => issueNotificationTicket(identity, config.session.sessionSecret, Date.now())).pipe(
    withFailurePhase('notification_ticket_issue'),
  );
  return Response.json(notificationTicketCodec.encode({ ticket }), { headers: NO_STORE });
});

/** The channel a socket path opens, or undefined for any other path. */
function socketChannel(pathname: string): NotificationSocketChannel | undefined {
  if (pathname === NOTIFICATION_PATHS.feed) return 'feed';
  return pathname === NOTIFICATION_PATHS.user ? 'user' : undefined;
}

/**
 * Browser entry at the main origin. Only upgrades and tickets reach it; socket
 * frames do not. Every failure ends here, as a 503 that names its record.
 */
export function handleNotificationRequest(request: Request, environment: NotificationWorkerEnvironment): Promise<Response> {
  const { pathname } = new URL(request.url);
  const channel = socketChannel(pathname);
  if (channel === undefined && pathname !== NOTIFICATION_PATHS.ticket) {
    return Promise.resolve(new Response(null, { status: 404, headers: NO_STORE }));
  }
  const gateway: GatewayRequest = {
    operation: channel === undefined ? 'ticket' : 'connect',
    channel,
    rayId: readRayIdHeader(request.headers) ?? undefined,
  };
  return runPromise((channel === undefined
    ? issueTicket(request, environment, gateway)
    : connectSocket(request, environment, channel, gateway)
  ).pipe(
    failWithRecordedDefects,
    Effect.catch((error) => Effect.sync(() => {
      const { operation, ...target } = gateway;
      return errorResponse('UNAVAILABLE', logNotificationFailure(operation, error, target));
    })),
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
export class NotificationAdministration extends WorkerEntrypoint<NotificationWorkerEnvironment>
  implements NotificationAdministrationBackend {
  announcements(query: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminAnnouncements(query)); }
  messages(query: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminMessages(query)); }
  send(request: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminSend(request)); }
  retract(request: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminRetract(request)); }
  senders(): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminSenders()); }
  pauseSender(command: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminPauseSender(command)); }
  get(id: string): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminGet(id)); }
  edit(id: string, command: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminEdit(id, command)); }
  remove(id: string, command: unknown): Promise<unknown> { return forwardFeedResult(feedOf(this.env).adminRemove(id, command)); }
}
