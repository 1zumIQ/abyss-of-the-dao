// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  isPathInsideRoot,
  startStreamingStaticServer,
} from './static-server';

describe('streaming static server', () => {
  it('rejects prefix siblings and parent escapes', () => {
    const root = path.resolve('/tmp/serve');
    expect(isPathInsideRoot(root, path.resolve('/tmp/serve/index.html'))).toBe(true);
    expect(isPathInsideRoot(root, path.resolve('/tmp/serve-evil/secret'))).toBe(false);
    expect(isPathInsideRoot(root, path.resolve('/tmp/serve/../serve-evil/x'))).toBe(false);
  });

  it('rejects directory requests', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'streaming-static-server-'));
    const server = await startStreamingStaticServer(root);
    try {
      await mkdir(path.join(root, 'assets'));
      await writeFile(path.join(root, 'index.html'), '<main>ok</main>');
      const status = await new Promise<number>((resolve, reject) => {
        get(`http://127.0.0.1:${server.port}/assets/`, (response) => {
          response.resume();
          resolve(response.statusCode ?? 0);
        }).once('error', reject);
      });
      expect(status).toBe(404);
    } finally {
      await server.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});
