import { createServer, request, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import { notificationDevelopmentProxy, routeNotificationUpgrades } from './notification-development-proxy';

const servers: Server[] = [];

async function listen(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

function upgrade(origin: string, path: string, headers: Record<string, string> = {}) {
  return new Promise<Readonly<{ status: number; protocol?: string; socket?: Duplex; head?: Buffer }>>((resolve, reject) => {
    const client = request(new URL(path, origin), {
      headers: { Connection: 'Upgrade', Upgrade: 'websocket', Origin: origin, ...headers },
    });
    client.on('error', reject);
    client.on('response', (response) => {
      response.resume();
      resolve({ status: response.statusCode! });
    });
    client.on('upgrade', (response, socket, head) => {
      const protocol = response.headers['sec-websocket-protocol'] as string | undefined;
      resolve({ status: response.statusCode!, ...(protocol === undefined ? {} : { protocol }), socket, head });
    });
    client.end();
  });
}

function nextData(socket: Duplex, head?: Buffer): Promise<string> {
  if (head && head.length > 0) return Promise.resolve(head.toString());
  return new Promise((resolve) => socket.once('data', (chunk: Buffer) => resolve(chunk.toString())));
}

/** Stands in for the Worker: accepts an upgrade, greets, then echoes. */
async function worker(seen: IncomingMessage[]): Promise<string> {
  const server = createServer((_request, response) => response.writeHead(426).end());
  server.on('upgrade', (incoming, socket) => {
    seen.push(incoming);
    if (incoming.headers.origin === 'https://foreign.example') {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Protocol: notifications.v1\r\n\r\nhello');
    socket.on('data', (chunk: Buffer) => socket.write(chunk));
    // HTTP servers keep upgraded sockets half-open; a real peer closes its side too.
    socket.on('end', () => socket.end());
  });
  return listen(server);
}

/** Stands in for Wiki's dev server, with a listener that destroys what its Worker refuses. */
async function developmentServer(target: string, destroyed: string[]): Promise<string> {
  const server = createServer();
  server.on('upgrade', (incoming, socket) => {
    destroyed.push(incoming.url!);
    socket.destroy();
  });
  routeNotificationUpgrades(server, target);
  return listen(server);
}

describe('notification development proxy', () => {
  it('forwards HTTP to a loopback Worker under its own Host, leaving upgrades to the plugin', () => {
    const proxy = notificationDevelopmentProxy({ NOTIFICATIONS_ZONE_ORIGIN: 'http://127.0.0.1:3004' });
    const [pattern, options] = Object.entries(proxy)[0]!;
    expect(options).toMatchObject({ target: 'http://127.0.0.1:3004', changeOrigin: true });
    expect(options.ws).toBeUndefined();
    const matcher = new RegExp(pattern);
    expect(matcher.test('/api/notifications/v1/feed')).toBe(true);
    expect(matcher.test('/api/notifications')).toBe(true);
    expect(matcher.test('/api/notifications-other')).toBe(false);
  });

  it('proxies nothing without a loopback origin', () => {
    expect(notificationDevelopmentProxy({})).toEqual({});
    expect(notificationDevelopmentProxy({ NOTIFICATIONS_ZONE_ORIGIN: 'https://daoyuan.mayuworld.com' })).toEqual({});
    expect(notificationDevelopmentProxy({ NOTIFICATIONS_ZONE_ORIGIN: 'not a url' })).toEqual({});
  });
});

describe('routeNotificationUpgrades', () => {
  it('keeps a socket alive past listeners that would destroy it', async () => {
    const seen: IncomingMessage[] = [];
    const destroyed: string[] = [];
    const target = await worker(seen);
    const origin = await developmentServer(target, destroyed);

    const { status, protocol, socket, head } = await upgrade(origin, '/api/notifications/v1/feed', {
      Cookie: 'session=value',
      'Sec-WebSocket-Protocol': 'notifications.v1, ticket.abc',
    });

    expect(status).toBe(101);
    expect(protocol).toBe('notifications.v1');
    expect(await nextData(socket!, head)).toBe('hello');
    socket!.write('ping');
    expect(await nextData(socket!)).toBe('ping');
    expect(destroyed).toEqual([]);
    expect(seen[0]!.headers).toMatchObject({
      host: new URL(target).host,
      origin,
      cookie: 'session=value',
      'sec-websocket-protocol': 'notifications.v1, ticket.abc',
    });
    const workerClosed = new Promise((resolve) => seen[0]!.socket.once('close', resolve));
    socket!.destroy();
    await workerClosed;
  });

  it('returns the Worker\'s refusal instead of a dropped connection', async () => {
    const destroyed: string[] = [];
    const origin = await developmentServer(await worker([]), destroyed);

    const { status } = await upgrade(origin, '/api/notifications/v1/feed', { Origin: 'https://foreign.example' });

    expect(status).toBe(403);
    expect(destroyed).toEqual([]);
  });

  it('leaves other upgrades to the existing listeners', async () => {
    const seen: IncomingMessage[] = [];
    const destroyed: string[] = [];
    const origin = await developmentServer(await worker(seen), destroyed);

    await expect(upgrade(origin, '/api/notifications-other')).rejects.toMatchObject({ code: 'ECONNRESET' });

    expect(destroyed).toEqual(['/api/notifications-other']);
    expect(seen).toEqual([]);
  });
});
