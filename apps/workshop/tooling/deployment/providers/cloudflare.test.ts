import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parse as parseDotenv } from 'dotenv';
import { describe, expect, it } from 'vitest';

import {
  cloudflareWorkersBuildEnvironment,
  cloudflareDevelopmentEnvironment,
  formatCloudflareDevelopmentSecrets,
  parseCloudflareWorkersBuildInput,
} from '../../environment/cloudflare-environment';
import {
  cloudflareWorkersDeployArguments,
  cloudflareRuntimeSecretNames,
  parseCloudflareDeploymentInput,
} from './cloudflare';

const ACCOUNT_ID = 'a'.repeat(32);

function deploymentEnvironment(
  target: 'preview' | 'production',
): Record<string, string> {
  const values = Object.fromEntries(
    cloudflareRuntimeSecretNames[target].map((name) => [name, `${name}-value`]),
  );
  return {
    ...values,
    CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID,
    CLOUDFLARE_API_TOKEN: 'cloudflare-api-token',
    DAOYUAN_ENVIRONMENT: target,
    DAOYUAN_AUTH_ORIGIN: target === 'production'
      ? 'https://daoyuan.mayuworld.com'
      : 'https://preview.daoyuan.mayuworld.com',
    PUBLIC_SITE_ORIGIN: target === 'production'
      ? 'https://daoyuan.mayuworld.com'
      : 'https://preview.daoyuan.mayuworld.com',
    DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: target === 'production'
      ? 'https://workshop-objects.daoyuan.mayuworld.com'
      : 'https://preview-workshop-objects.daoyuan.mayuworld.com',
    DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: ACCOUNT_ID,
    KV_REST_API_URL: 'https://example.upstash.io',
    ...(target === 'production'
      ? {
        STORAGE_PROD_DATABASE_URL:
          'postgresql://user:password@example-pooler.neon.tech/database',
      }
      : {
        STORAGE_PREVIEW_DATABASE_URL:
          'postgresql://user:password@example-pooler.neon.tech/database',
      }),
  };
}

describe('Cloudflare Workshop deployment input', () => {
  it('isolates the public Workers Builds input from runtime secrets', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-builds-env-'));
    const input = parseCloudflareWorkersBuildInput({
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: '{"schemaVersion":1}',
      DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://objects.example',
      PUBLIC_SITE_ORIGIN: 'https://preview.example',
    });
    try {
      const environment = await cloudflareWorkersBuildEnvironment(projectRoot, {
        NODE_ENV: 'production',
        DAOYUAN_ENVIRONMENT: 'production',
        PATH: '/bin',
        DAOYUAN_AUTH_SESSION_SECRET: 'must-not-survive',
        STORAGE_PROD_DATABASE_URL: 'must-not-survive',
        VERCEL_ENV: 'production',
      }, input);

      expect(environment).toMatchObject(input);
      expect(environment.DAOYUAN_AUTH_SESSION_SECRET).toBe('');
      expect(environment.STORAGE_PROD_DATABASE_URL).toBe('');
      expect(environment.VERCEL_ENV).toBe('');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('preserves dashboard runtime bindings in Workers Builds deploys', () => {
    for (const action of ['deploy', 'upload'] as const) {
      const arguments_ = cloudflareWorkersDeployArguments(
        '/workspace/apps/workshop',
        action,
      );
      expect(arguments_).toContain('--keep-vars');
      expect(arguments_).toContain('--strict');
      expect(arguments_).not.toContain('--secrets-file');
    }
  });

  it('projects only the selected Preview runtime bindings', () => {
    const input = parseCloudflareDeploymentInput(
      'preview',
      deploymentEnvironment('preview'),
    );

    expect(input.accountId).toBe(ACCOUNT_ID);
    expect(input.apiToken).toBe('cloudflare-api-token');
    expect(Object.keys(input.runtimeSecrets).sort()).toEqual(
      [...cloudflareRuntimeSecretNames.preview].sort(),
    );
    expect(input.runtimeSecrets).not.toHaveProperty('CLOUDFLARE_API_TOKEN');
    expect(input.runtimeSecrets).not.toHaveProperty('CRON_SECRET');
    expect(input.runtimeSecrets).not.toHaveProperty(
      'STORAGE_PROD_DATABASE_URL',
    );
  });

  it('rejects cross-account R2 credentials and mismatched runtime identity', () => {
    expect(() => parseCloudflareDeploymentInput('production', {
      ...deploymentEnvironment('production'),
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: 'b'.repeat(32),
    })).toThrow(
      /DAOYUAN_ENVIRONMENT[\s\S]*DAOYUAN_WORKSHOP_R2_ACCOUNT_ID/u,
    );
  });

  it('runs development with the isolated Preview trust and secret set', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'workshop-cloudflare-env-'));
    const preview = deploymentEnvironment('preview');
    preview.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY = JSON.stringify({
      schemaVersion: 1,
      data: {
        trustDomain: 'preview',
        keys: [{ keyId: 'preview-v1', algorithm: 'Ed25519' }],
      },
    });
    try {
      await writeFile(
        join(projectRoot, '.env.cloudflare.preview'),
        Object.entries(preview).map(([name, value]) => (
          `${name}="${value}"`
        )).join('\n'),
        'utf8',
      );
      await writeFile(
        join(projectRoot, '.env.local'),
        'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY="contaminated"\nCRON_SECRET="production-only"\n',
        'utf8',
      );

      const environment = await cloudflareDevelopmentEnvironment(projectRoot, {
        ...process.env,
        DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: 'inherited',
        VERCEL_ENV: 'production',
      });

      expect(environment).toMatchObject({
        DAOYUAN_ENVIRONMENT: 'development',
        DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY:
          preview.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY,
        CLOUDFLARE_ENV: '',
        CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
      });
      expect(environment.CRON_SECRET).toBe('');
      expect(environment.VERCEL_ENV).toBe('');
      const devVars = formatCloudflareDevelopmentSecrets(environment);
      expect(devVars).toContain(
        `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN='${
          preview.DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN
        }'`,
      );
      expect(devVars).not.toContain('CLOUDFLARE_API_TOKEN');
      expect(devVars).not.toContain('CRON_SECRET');
      expect(parseDotenv(devVars).DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY)
        .toBe(preview.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});
