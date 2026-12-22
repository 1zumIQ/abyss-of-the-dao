import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { workshopBucketCors } from './provision';
import { workshopBucketCorsConfiguration } from './bucket-cors';

const readPolicy = vi.fn();
const applyPolicy = vi.fn();

vi.mock('./bucket-cors', async (importOriginal) => ({
  ...await importOriginal<typeof import('./bucket-cors')>(),
  createWranglerCorsDependencies: (_configuration: unknown, options: { log(message: string): void }) => ({
    readPolicy,
    applyPolicy,
    log: options.log,
  }),
}));

const credentials = { accountId: 'a'.repeat(32), apiToken: 'test-token-value' };

async function context(environment: Readonly<Record<string, string>> = {}) {
  // An empty workspace keeps the developer's .env.cloudflare.<target> out of the test.
  const workspaceRoot = await mkdtemp(join(tmpdir(), 'workshop-storage-'));
  return { workspaceRoot, repositoryRoot: workspaceRoot, environment, log: () => undefined, signal: new AbortController().signal };
}

afterEach(() => {
  readPolicy.mockReset();
  applyPolicy.mockReset();
});

describe('workshopBucketCors', () => {
  it('blocks without Cloudflare credentials and names only the variables', async () => {
    await expect(workshopBucketCors.credentials('preview', await context())).rejects.toMatchObject({
      status: 'blocked',
      missing: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
    });
    await expect(workshopBucketCors.credentials('preview', await context({
      CLOUDFLARE_ACCOUNT_ID: credentials.accountId,
      CLOUDFLARE_API_TOKEN: credentials.apiToken,
    }))).resolves.toEqual(credentials);
  });

  it('reports drift without writing on a dry run', async () => {
    readPolicy.mockResolvedValue({ rules: [] });
    const result = await workshopBucketCors.sync({ target: 'production', bucket: 'public', apply: false, credentials }, await context());
    expect(applyPolicy).not.toHaveBeenCalled();
    expect(result).toEqual({
      target: 'production',
      scope: 'public',
      bucketName: 'daoyuan-workshop-public',
      allowedOrigins: ['https://daoyuan.mayuworld.com'],
      state: 'drift',
    });
  });

  it('reports a converged private bucket as current', async () => {
    readPolicy.mockResolvedValue(workshopBucketCorsConfiguration('private', 'preview').policy);
    const result = await workshopBucketCors.sync({ target: 'preview', bucket: 'private', apply: true, credentials }, await context());
    expect(applyPolicy).not.toHaveBeenCalled();
    expect(result).toMatchObject({ bucketName: 'daoyuan-workshop-preview-private', state: 'current' });
  });
});
