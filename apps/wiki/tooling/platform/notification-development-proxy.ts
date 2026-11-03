import { request as httpRequest, type IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import type { Plugin, ProxyOptions } from 'vite';

const NOTIFICATION_PATH = /^\/api\/notifications(?:\/|\?|$)/u;

function notificationDevelopmentOrigin(environment: Readonly<Record<string, string | undefined>>): string | null {
  const value = environment.NOTIFICATIONS_ZONE_ORIGIN?.trim();
  if (!value) return null;
  let origin: URL;
  try {
    origin = new URL(value);
  } catch {
    return null;
  }
  if (
    origin.protocol !== 'http:'
    || !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
    || origin.pathname !== '/'
    || origin.search || origin.hash || origin.username || origin.password
  ) return null;
  return origin.origin;
}

/** Production routes these paths to the notification Worker; loopback development proxies them. */
export function notificationDevelopmentProxy(
  environment: Readonly<Record<string, string | undefined>>,
): Record<string, ProxyOptions> {
  const origin = notificationDevelopmentOrigin(environment);
  if (!origin) return {};
  return {
    [NOTIFICATION_PATH.source]: {
      target: origin,
      // Set only Host. Wrangler dev rewrites an Origin that matches Host to its own
      // address, which would fail the Worker's Origin check on every same-origin call.
      changeOrigin: true,
    },
  };
}

function statusLine(response: IncomingMessage): string {
  return `HTTP/1.1 ${response.statusCode} ${response.statusMessage}\r\n`;
}

function forwardUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer, origin: string): void {
  const url = new URL(request.url!, origin);
  const upstream = httpRequest(url, { method: request.method, headers: { ...request.headers, host: url.host } });
  socket.on('error', () => upstream.destroy());
  upstream.on('error', () => socket.destroy());
  upstream.on('response', (response) => {
    // A refused upgrade carries the Worker's status, as the browser would see it deployed.
    response.resume();
    socket.end(`${statusLine(response)}Connection: close\r\n\r\n`);
  });
  upstream.on('upgrade', (response, upstreamSocket, upstreamHead) => {
    const headers = response.rawHeaders.flatMap((value, index, all) => (
      index % 2 === 0 ? [`${value}: ${all[index + 1]}\r\n`] : []
    ));
    socket.write(`${statusLine(response)}${headers.join('')}\r\n`);
    if (upstreamHead.length > 0) socket.write(upstreamHead);
    if (head.length > 0) upstreamSocket.write(head);
    // `pipe` does not propagate an abrupt close, which would strand the Worker's socket.
    upstreamSocket.on('error', () => socket.destroy());
    socket.on('error', () => upstreamSocket.destroy());
    upstreamSocket.on('close', () => socket.destroy());
    socket.on('close', () => upstreamSocket.destroy());
    upstreamSocket.pipe(socket).pipe(upstreamSocket);
  });
  upstream.end();
}

type UpgradeEmitter = Readonly<{ emit: (event: string, ...args: never[]) => boolean }>;

/**
 * `@cloudflare/vite-plugin` handles every non-Vite upgrade by asking Wiki's Worker, then
 * destroys the socket when that Worker returns none. A listener cannot stop another
 * listener, so these upgrades must never reach `upgrade` listeners, Vite's proxy included.
 */
export function routeNotificationUpgrades(server: UpgradeEmitter, origin: string): void {
  const emit = server.emit.bind(server) as (event: string, ...args: unknown[]) => boolean;
  (server as { emit: (event: string, ...args: unknown[]) => boolean }).emit = (event, ...args) => {
    const [request, socket, head] = args as [IncomingMessage, Duplex, Buffer];
    if (event !== 'upgrade' || !NOTIFICATION_PATH.test(request.url ?? '')) return emit(event, ...args);
    forwardUpgrade(request, socket, head, origin);
    return true;
  };
}

export function notificationDevelopmentSockets(environment: Readonly<Record<string, string | undefined>>): Plugin {
  return {
    name: 'daoyuan:notification-development-sockets',
    apply: 'serve',
    configureServer(server) {
      const origin = notificationDevelopmentOrigin(environment);
      if (origin && server.httpServer) routeNotificationUpgrades(server.httpServer as unknown as UpgradeEmitter, origin);
    },
  };
}
