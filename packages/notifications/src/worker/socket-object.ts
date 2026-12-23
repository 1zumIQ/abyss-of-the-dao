import 'server-only';

import { DurableObject } from 'cloudflare:workers';
import type { z } from 'zod';
import {
  NOTIFICATION_AUTH_CLOSE_CODE,
  NOTIFICATION_PING,
  NOTIFICATION_PONG,
  NOTIFICATION_SOCKET_PROTOCOL,
  type NotificationResponseFrame,
} from '@daoyuan/notifications/contracts';

import { logNotificationFailure } from './diagnostics';
import { NotificationDomainError } from './rules';

export const CONNECT_ACCOUNT_HEADER = 'X-Notification-Account';
export const CONNECT_EXPIRES_HEADER = 'X-Notification-Expires';
export const CONNECT_PROTOCOL_HEADER = 'X-Notification-Protocol';

/** Every valid request fits well within this; the object is shared, so refuse the rest unread. */
const MAX_FRAME_LENGTH = 4_096;
const MAX_SOCKETS_PER_ACCOUNT = 16;

export type NotificationConnection = Readonly<{ account: string; expiresAt: number }>;

function respond(socket: WebSocket, frame: NotificationResponseFrame): void {
  socket.send(JSON.stringify(frame));
}

/**
 * A hibernating socket endpoint. The gateway authenticates before it forwards an
 * upgrade, so the connect headers are trusted; browsers never reach this object directly.
 */
export abstract class NotificationSocketObject<
  Env,
  Request_ extends Readonly<{ id: number }>,
  Frame extends Readonly<{ type: string }>,
> extends DurableObject<Env> {
  protected abstract readonly requestSchema: z.ZodType<Request_>;
  protected abstract hello(connection: NotificationConnection): Extract<Frame, { type: 'hello' }>;
  protected abstract handle(request: Request_, connection: NotificationConnection): unknown;

  constructor(context: DurableObjectState, environment: Env) {
    super(context, environment);
    context.setWebSocketAutoResponse(new WebSocketRequestResponsePair(NOTIFICATION_PING, NOTIFICATION_PONG));
  }

  protected tags(_connection: NotificationConnection): string[] {
    return [];
  }

  override fetch(request: Request): Response {
    const connection: NotificationConnection = {
      account: request.headers.get(CONNECT_ACCOUNT_HEADER)!,
      expiresAt: Number(request.headers.get(CONNECT_EXPIRES_HEADER)),
    };
    const tags = this.tags(connection);
    // Tags scope this to one account in the feed; a user object holds only its own sockets.
    const existing = this.ctx.getWebSockets(tags[0]);
    if (existing.length >= MAX_SOCKETS_PER_ACCOUNT) existing[0]?.close(1013, 'Too many connections');
    // One synchronous turn: nothing can commit between this snapshot and accept,
    // and a snapshot that throws leaves no accepted socket behind.
    const hello = JSON.stringify(this.hello(connection));
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, tags);
    server.serializeAttachment(connection);
    server.send(hello);
    const headers = request.headers.get(CONNECT_PROTOCOL_HEADER) === null
      ? undefined
      : { 'Sec-WebSocket-Protocol': NOTIFICATION_SOCKET_PROTOCOL };
    return new Response(null, { status: 101, webSocket: client, headers });
  }

  override webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    const connection = this.liveConnection(socket);
    if (!connection) return;
    if (typeof message !== 'string') {
      socket.close(1003, 'Text frames only');
      return;
    }
    if (message.length > MAX_FRAME_LENGTH) {
      socket.close(1009, 'Frame too large');
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(message);
    } catch {
      socket.close(1007, 'Malformed frame');
      return;
    }
    const requestId = (raw as Readonly<{ id?: unknown }> | null)?.id;
    if (typeof requestId !== 'number') {
      socket.close(1007, 'Malformed frame');
      return;
    }
    const request = this.requestSchema.safeParse(raw);
    if (!request.success) {
      respond(socket, { type: 'res', id: requestId, ok: false, code: 'INVALID_REQUEST' });
      return;
    }
    let data: unknown;
    try {
      data = this.handle(request.data, connection);
    } catch (error) {
      if (error instanceof NotificationDomainError) {
        respond(socket, { type: 'res', id: requestId, ok: false, code: error.code });
        return;
      }
      const failureId = logNotificationFailure('socket_request', error, { account: connection.account });
      respond(socket, { type: 'res', id: requestId, ok: false, code: 'UNAVAILABLE', failureId });
      return;
    }
    respond(socket, { type: 'res', id: requestId, ok: true, data });
  }

  /** Encodes a frame once and sends it; a dead or expired socket never blocks the rest. */
  protected broadcast(frame: Frame, tag?: string): void {
    const encoded = JSON.stringify(frame);
    for (const socket of this.ctx.getWebSockets(tag)) {
      if (!this.liveConnection(socket)) continue;
      try {
        socket.send(encoded);
      } catch {
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- workerd throws when closing a socket the peer already closed; a dead socket must not block the broadcast to the rest.
        try { socket.close(1011, 'Connection unavailable'); } catch { /* Already closed. */ }
      }
    }
  }

  private liveConnection(socket: WebSocket): NotificationConnection | null {
    // This object wrote the attachment at accept, and a deployment drops every socket.
    const connection = socket.deserializeAttachment() as NotificationConnection;
    if (connection.expiresAt > Date.now()) return connection;
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- workerd throws when closing a socket the peer already closed, which is the outcome an expired connection needs.
    try { socket.close(NOTIFICATION_AUTH_CLOSE_CODE, 'Authentication expired'); } catch { /* Already closed. */ }
    return null;
  }
}
