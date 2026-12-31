import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  httpsOriginSchema,
  requireCloudflareZoneId,
  requireTargetEnvironmentFile,
  resolveCloudflareAccountCredentials,
} from './target';

const accountId = 'a'.repeat(32);

it.each(['', 'example.com', 'http://example.com', 'https://example.com/', 'https://user@example.com', ' https://example.com'])(
  'reports %j as an invalid HTTPS origin instead of throwing',
  (value) => {
    expect(httpsOriginSchema.safeParse(value).success).toBe(false);
    expect(httpsOriginSchema.safeParse('https://example.com:8443').success).toBe(true);
  },
);

describe('requireCloudflareZoneId', () => {
  it('prefers the flag, falls back to CLOUDFLARE_ZONE_ID and blocks without either', () => {
    expect(requireCloudflareZoneId(' zone ', { CLOUDFLARE_ZONE_ID: 'other' })).toBe('zone');
    expect(requireCloudflareZoneId(undefined, { CLOUDFLARE_ZONE_ID: 'other' })).toBe('other');
    expect(() => requireCloudflareZoneId(undefined, {})).toThrow(
      expect.objectContaining({ status: 'blocked', missing: ['CLOUDFLARE_ZONE_ID'] }),
    );
  });
});

describe('requireTargetEnvironmentFile', () => {
  it('returns a readable file and blocks with its repository-relative name', async () => {
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'daoyuan-target-'));
    await writeFile(join(workspaceRoot, '.env.cloudflare.preview'), 'A=1\n');
    const options = { workspaceRoot, workspace: 'apps/example', kind: 'cloudflare', target: 'preview' } as const;
    await expect(requireTargetEnvironmentFile(options)).resolves.toBe(join(workspaceRoot, '.env.cloudflare.preview'));
    await expect(requireTargetEnvironmentFile({ ...options, target: 'production' })).rejects.toMatchObject({
      status: 'blocked',
      missing: ['apps/example/.env.cloudflare.production'],
    });
  });

  it('does not call a file that cannot be read missing', async () => {
    const workspaceRoot = join(await mkdtemp(join(tmpdir(), 'daoyuan-target-')), 'not-a-directory');
    await writeFile(workspaceRoot, '');
    const failure = await requireTargetEnvironmentFile({ workspaceRoot, workspace: 'apps/example', kind: 'cloudflare', target: 'preview' })
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ status: 'blocked', message: expect.stringContaining('ENOTDIR'), missing: [] });
  });

  it('reads an override variable and reports it instead of the default file', async () => {
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'daoyuan-target-'));
    await writeFile(join(workspaceRoot, 'custom.env'), 'A=1\n');
    const options = { workspaceRoot, workspace: 'apps/example', kind: 'database', target: 'preview' } as const;
    await expect(requireTargetEnvironmentFile({
      ...options,
      override: { name: 'EXAMPLE_ENV_FILE', environment: { EXAMPLE_ENV_FILE: 'custom.env' } },
    })).resolves.toBe(join(workspaceRoot, 'custom.env'));
    await expect(requireTargetEnvironmentFile({
      ...options,
      override: { name: 'EXAMPLE_ENV_FILE', environment: { EXAMPLE_ENV_FILE: 'absent.env' } },
    })).rejects.toMatchObject({ status: 'blocked', missing: ['EXAMPLE_ENV_FILE'] });
  });
});

describe('resolveCloudflareAccountCredentials', () => {
  it('takes each variable from the environment, else the file', () => {
    expect(resolveCloudflareAccountCredentials(
      { CLOUDFLARE_API_TOKEN: 'environment-token' },
      { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: 'file-token' },
      'apps/example/.env.cloudflare.preview',
    )).toEqual({ accountId, apiToken: 'environment-token' });
  });

  it('blocks naming only the missing or malformed variables', () => {
    const failure = (() => {
      try {
        resolveCloudflareAccountCredentials({ CLOUDFLARE_ACCOUNT_ID: 'not-an-account', CLOUDFLARE_API_TOKEN: 'secret-value' }, null, 'file');
      } catch (error) {
        return error;
      }
    })();
    expect(failure).toMatchObject({ status: 'blocked', missing: ['CLOUDFLARE_ACCOUNT_ID'] });
    expect(JSON.stringify(failure) + String(failure)).not.toMatch(/secret-value|not-an-account/u);
    expect(() => resolveCloudflareAccountCredentials({}, null, 'file')).toThrow(
      expect.objectContaining({ missing: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'] }),
    );
  });
});
