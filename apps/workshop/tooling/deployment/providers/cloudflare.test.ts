import { describe, expect, it } from 'vitest';

import {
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
});
