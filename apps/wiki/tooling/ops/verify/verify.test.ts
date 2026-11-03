import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { describe, expect, it } from 'vitest';

import env from './env';
import imageCache from './image-cache';

describe('wiki.verify.env', () => {
  it('reports invalid variables by name only and leaves process.env untouched', async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-verify-env-'));
    try {
      fs.writeFileSync(path.join(workspaceRoot, '.env.production'), [
        'DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare',
        'KV_REST_API_URL=not-a-url-sentinel',
      ].join('\n'));
      const before = { ...process.env };
      const { context } = await createTestOperationContext({ workspaceRoot });
      const result = await env.run({ app: 'wiki' }, context);

      expect(result.status).toBe('failed');
      expect(result.data).toMatchObject({ loadedEnvFiles: ['.env.production'] });
      expect(result.reason).toContain('KV_REST_API_URL');
      expect(JSON.stringify(result)).not.toContain('not-a-url-sentinel');
      expect(process.env).toEqual(before);
    } finally {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});

describe('wiki.verify.image-cache', () => {
  it('fails before any request for a non-canonical image URL', async () => {
    const { context, steps } = await createTestOperationContext();
    await expect(imageCache.run({ origin: 'http://example.com', imageUrl: 'http://example.com/x' }, context))
      .rejects.toMatchObject({ status: 'failed' });
    expect(steps).toMatchObject([{ name: 'validate-urls', status: 'failed' }]);
  });
});
