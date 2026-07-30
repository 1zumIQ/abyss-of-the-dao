import { describe, expect, it } from 'vitest';

import { resolveWorkshopDeploymentRequest } from './contracts';

describe('Workshop deployment selection', () => {
  it('keeps an ordinary build provider-explicit without requiring a target', () => {
    expect(resolveWorkshopDeploymentRequest('build', {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    })).toEqual({
      action: 'build',
      provider: 'cloudflare',
      target: null,
    });
  });

  it('selects exactly one provider and deployment target', () => {
    expect(resolveWorkshopDeploymentRequest('deploy', {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'vercel',
      DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET: 'production',
    })).toEqual({
      action: 'deploy',
      provider: 'vercel',
      target: 'production',
    });
  });

  it.each([
    [
      'missing provider',
      'build',
      {},
      'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER',
    ],
    [
      'unknown provider',
      'build',
      { DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'auto' },
      'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER',
    ],
    [
      'missing deployment target',
      'deploy',
      { DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare' },
      'DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET',
    ],
    [
      'unknown deployment target',
      'publish',
      {
        DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
        DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET: 'development',
      },
      'DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET',
    ],
  ])('fails closed for %s', (_label, action, environment, variableName) => {
    expect(() => resolveWorkshopDeploymentRequest(action, environment))
      .toThrow(variableName);
  });
});
