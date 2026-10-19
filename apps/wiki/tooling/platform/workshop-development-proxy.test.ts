import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer as createHttpServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createServer } from 'vite';
import { describe, expect, it } from 'vitest';

import { workshopDevelopmentProxy } from './workshop-development-proxy';

describe('Workshop development proxy', () => {
  it.each([
    { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false', WORKSHOP_ZONE_ORIGIN: 'http://127.0.0.1:3001' },
    { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', WORKSHOP_ZONE_ORIGIN: 'https://preview.example' },
    { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', WORKSHOP_ZONE_ORIGIN: 'http://127.0.0.1:3001/path' },
  ])('does not forward credentials to disabled or non-loopback targets: %j', (environment) => {
    expect(workshopDevelopmentProxy(environment)).toEqual({});
  });

  it('preserves zone requests, cookies, origin, RSC and WebSocket upgrades', async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'daoyuan-wiki-proxy-test-'));
    const upstream = createHttpServer(async (incoming, response) => {
      const body: Buffer[] = [];
      for await (const chunk of incoming) body.push(Buffer.from(chunk));
      response.writeHead(200, { 'Content-Type': 'application/json', 'X-Daoyuan-Zone': 'workshop' });
      response.end(JSON.stringify({
        body: Buffer.concat(body).toString(),
        headers: incoming.headers,
        method: incoming.method,
        url: incoming.url,
      }));
    });
    upstream.on('upgrade', (incoming, socket) => {
      const accept = createHash('sha1')
        .update(`${incoming.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64');
      socket.end([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        `X-Test-Path: ${incoming.url}`,
        '', '',
      ].join('\r\n'));
    });
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const proxy = await createServer({
      configFile: false,
      envFile: false,
      cacheDir,
      logLevel: 'silent',
      server: {
        host: '127.0.0.1',
        port: 0,
        proxy: workshopDevelopmentProxy({
          DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
          WORKSHOP_ZONE_ORIGIN: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`,
        }),
      },
    });
    try {
      await proxy.listen();
      const origin = `http://127.0.0.1:${(proxy.httpServer!.address() as AddressInfo).port}`;
      const response = await fetch(`${origin}/workshop/api/admin/notifications?cursor=next`, {
        method: 'POST',
        headers: { Cookie: 'session=fixture', Origin: origin, RSC: '1' },
        body: 'notification payload',
      });
      expect(response.headers.get('X-Daoyuan-Zone')).toBe('workshop');
      expect(await response.json()).toMatchObject({
        body: 'notification payload',
        method: 'POST',
        url: '/workshop/api/admin/notifications?cursor=next',
        headers: { cookie: 'session=fixture', origin, host: new URL(origin).host, rsc: '1' },
      });
      for (const path of ['/workshop?tab=all', '/workshop.rsc', '/workshop-static/@vite/client']) {
        expect(await (await fetch(`${origin}${path}`)).json()).toMatchObject({ url: path });
      }
      const upgradedPath = await new Promise<string | undefined>((resolve, reject) => {
        const upgrade = request(`${origin}/workshop-static/?token=fixture`, {
          headers: {
            Connection: 'Upgrade', Upgrade: 'websocket',
            'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version': '13',
          },
        });
        upgrade.once('error', reject);
        upgrade.once('response', () => reject(new Error('Expected a WebSocket upgrade')));
        upgrade.once('upgrade', (response, socket) => {
          socket.destroy();
          resolve(response.headers['x-test-path'] as string | undefined);
        });
        upgrade.end();
      });
      expect(upgradedPath).toBe('/workshop-static/?token=fixture');
    } finally {
      await proxy.close();
      await new Promise<void>((resolve, reject) => upstream.close(error => error ? reject(error) : resolve()));
      await rm(cacheDir, { recursive: true, force: true });
    }
  });
});
