import 'server-only';

import { Actor } from '@cloudflare/actors';
import { notificationChangedSignalCodec } from '@daoyuan/notifications/contracts';
import { connectionAttachmentCodec, notificationInboxName } from '../contracts';
import { hasNotificationOrigin, readNotificationSession } from '../security';

import type { NotificationActorEnvironment } from './environment';

export abstract class NotificationSocketActor<
  Env extends NotificationActorEnvironment = NotificationActorEnvironment,
> extends Actor<Env> {
  protected socketAuthorizer(): (accountKey: string) => boolean { return () => true; }

  override async fetch(request: Request): Promise<Response> {
    if (request.method !== 'GET' || request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(null, { status: 426 });
    }
    if (!hasNotificationOrigin(request)) return new Response(null, { status: 403 });
    const session = await readNotificationSession(request);
    if (!session) return new Response(null, { status: 401 });
    const accountKey = this.env.InboxActor.idFromName(notificationInboxName(session.subject)).toString();
    if (!this.socketAuthorizer()(accountKey)) return new Response(null, { status: 403 });
    // Actors copies URL parameters to attachments. Supply a server-owned URL and
    // replace the attachment so browser input and credentials cannot persist.
    const cleanRequest = new Request(`${new URL(request.url).origin}/ws`);
    const { client, server } = this.sockets.acceptWebSocket(cleanRequest);
    server.serializeAttachment?.(connectionAttachmentCodec.encode({
      accountKey, expiresAt: session.expiresAt,
    }));
    return new Response(null, { status: 101, webSocket: client });
  }

  changed(): void {
    if (this.sockets.connections.size === 0) return;
    this.notifyConnections(this.socketAuthorizer());
  }

  protected notifyConnections(authorize: (accountKey: string) => boolean): void {
    if (this.sockets.connections.size === 0) return;
    const message = notificationChangedSignalCodec.encodeJson({ type: 'changed' });
    for (const [connectionId, socket] of this.sockets.connections) {
      try {
        const attachment = connectionAttachmentCodec.safeDecode(socket.deserializeAttachment?.());
        if (!attachment.success || attachment.data.data.expiresAt <= Date.now()
          || !authorize(attachment.data.data.accountKey)) {
          this.sockets.connections.delete(connectionId);
          try { socket.close(4401, 'Authentication expired'); } catch { /* Already closed. */ }
          continue;
        }
        // Actors restores hibernating connections. Send directly in this
        // authorized loop so a failed connection is isolated and fanout is
        // linear rather than repeatedly scanning the SDK's connection map.
        socket.send(message);
      } catch {
        this.sockets.connections.delete(connectionId);
        try { socket.close(1011, 'Connection unavailable'); } catch { /* Already closed. */ }
      }
    }
  }

  override async webSocketMessage(socket: WebSocket): Promise<void> {
    // Mutations belong to HTTP. Client messages carry no application protocol.
    const attachment = connectionAttachmentCodec.safeDecode(socket.deserializeAttachment());
    if (!attachment.success || attachment.data.data.expiresAt <= Date.now()) {
      await this.webSocketClose(socket, 4401);
    }
  }

  override async webSocketClose(socket: WebSocket, code: number): Promise<void> {
    for (const [id, connection] of this.sockets.connections) {
      if (connection === socket) this.sockets.connections.delete(id);
    }
    // A browser can disconnect without a close frame (1005), which cannot be
    // echoed in a close frame. Preserve only our authentication close codes.
    try { socket.close(code === 4401 || code === 4403 ? code : 1000, 'Connection closed'); } catch { /* Already closed. */ }
  }

  override async webSocketError(socket: WebSocket): Promise<void> {
    for (const [id, connection] of this.sockets.connections) {
      if (connection === socket) this.sockets.connections.delete(id);
    }
    try { socket.close(1011, 'Connection unavailable'); } catch { /* Already closed. */ }
  }
}
