import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { privateBucketCorsPolicy } from '../../storage/sync-private-bucket-cors';
import corsSync from './cors-sync';
import lifecycleSync from './lifecycle-sync';

const readPolicy = vi.fn();
const applyPolicy = vi.fn();

vi.mock('../../storage/bucket-cors', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../storage/bucket-cors')>(),
  createWranglerCorsDependencies: (_configuration: unknown, options: { log(message: string): void }) => ({
    readPolicy,
    applyPolicy,
    log: options.log,
  }),
}));

const credentials = {
  CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
  CLOUDFLARE_API_TOKEN: 'test-token-value',
};

async function context(environment: Readonly<Record<string, string>> = credentials) {
  // An empty workspace keeps the developer's .env.cloudflare.<target> out of the test.
  return createTestOperationContext({ environment, workspaceRoot: await mkdtemp(join(tmpdir(), 'workshop-storage-')) });
}

afterEach(() => {
  vi.unstubAllGlobals();
  readPolicy.mockReset();
  applyPolicy.mockReset();
});

describe('workshop.storage.cors-sync', () => {
  it('blocks without Cloudflare credentials and names only the variables', async () => {
    const { context: missing, steps } = await context({});
    await expect(corsSync.run({ target: 'preview', scope: 'private', apply: false }, missing)).rejects.toMatchObject({
      status: 'blocked',
      missing: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
    });
    expect(steps.map(({ name, status }) => [name, status])).toEqual([['resolve-credentials', 'blocked']]);
  });

  it('reports drift without writing on a dry run', async () => {
    readPolicy.mockResolvedValue({ rules: [] });
    const { context: run, steps } = await context();
    const result = await corsSync.run({ target: 'production', scope: 'public', apply: false }, run);
    expect(applyPolicy).not.toHaveBeenCalled();
    expect(result).toEqual({
      status: 'passed',
      data: {
        target: 'production',
        scope: 'public',
        bucketName: 'daoyuan-workshop-public',
        allowedOrigins: ['https://daoyuan.mayuworld.com'],
        state: 'drift',
        applied: false,
      },
    });
    expect(steps.map(({ name }) => name)).toEqual(['resolve-credentials', 'plan-cors']);
  });

  it('reports a converged private bucket as current', async () => {
    readPolicy.mockResolvedValue(privateBucketCorsPolicy('preview'));
    const { context: run } = await context();
    const result = await corsSync.run({ target: 'preview', scope: 'private', apply: true }, run);
    expect(applyPolicy).not.toHaveBeenCalled();
    expect(result.data).toMatchObject({ bucketName: 'daoyuan-workshop-preview-private', state: 'current', applied: false });
  });
});

describe('workshop.storage.lifecycle-sync', () => {
  it('plans an appended rule without writing on a dry run', async () => {
    const fetch = vi.fn(async () => Response.json({ success: true, errors: [], result: { rules: [] } }));
    vi.stubGlobal('fetch', fetch);
    const { context: run, steps } = await context();
    const result = await lifecycleSync.run({ target: 'preview', apply: false }, run);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toEqual([expect.any(String), expect.objectContaining({ method: 'GET' })]);
    expect(result).toEqual({
      status: 'passed',
      data: {
        target: 'preview',
        bucketName: 'daoyuan-workshop-preview-private',
        ruleId: 'script-review-artifacts-expire-90d',
        state: 'drift',
        change: 'append',
        ruleCount: 1,
        applied: false,
      },
    });
    expect(steps.map(({ name }) => name)).toEqual(['resolve-credentials', 'plan-lifecycle']);
  });
});
