import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createServer } from 'vite';
import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_DEVELOPMENT_ASSET_BASE,
  workshopDevelopmentBase,
} from './cloudflare-development-base';

describe('Workshop development asset base', () => {
  it('serves namespaced Vite assets while retaining canonical application URLs', async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'daoyuan-workshop-base-test-'));
    const server = await createServer({
      configFile: false,
      envFile: false,
      cacheDir,
      logLevel: 'silent',
      appType: 'custom',
      base: WORKSHOP_DEVELOPMENT_ASSET_BASE,
      server: { host: '127.0.0.1', port: 0 },
      plugins: [workshopDevelopmentBase(), {
        name: 'test-application-adapter',
        configureServer(server) {
          return () => server.middlewares.use((request, response) => {
            response.setHeader('Content-Type', 'application/json');
            response.end(JSON.stringify({ url: request.originalUrl, routedUrl: request.url }));
          });
        },
      }],
    });
    try {
      await server.listen();
      const origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
      for (const path of ['/workshop', '/workshop?tab=all', '/workshop/admin/notifications', '/workshop.rsc']) {
        const response = await fetch(`${origin}${path}`);
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ url: path, routedUrl: path });
      }
      const asset = await fetch(`${origin}/workshop-static/@vite/client`);
      expect(asset.status).toBe(200);
      expect(asset.headers.get('Content-Type')).toContain('javascript');
      await asset.body?.cancel();
    } finally {
      await server.close();
      await rm(cacheDir, { recursive: true, force: true });
    }
  });
});
