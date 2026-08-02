import { describe, expect, it } from 'vitest';

import { resolveWorkshopDeploymentRequest } from './contracts';

describe('Workshop deployment selection', () => {
  it('accepts the provider from the internal Turbo build task', () => {
    expect(resolveWorkshopDeploymentRequest(['build'], {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
    })).toEqual({
      action: 'build',
      provider: 'cloudflare',
      target: null,
    });
  });

  it('preserves a validated target for an internal deployment build', () => {
    expect(resolveWorkshopDeploymentRequest(['build'], {
      DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
      DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET: 'production',
    })).toEqual({
      action: 'build',
      provider: 'cloudflare',
      target: 'production',
    });
  });

  it('selects an explicit provider and deployment target from the command', () => {
    expect(resolveWorkshopDeploymentRequest(
      ['deploy', 'vercel', 'production'],
      { DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare' },
    )).toEqual({
      action: 'deploy',
      provider: 'vercel',
      target: 'production',
    });
  });

  it('supports provider-explicit standalone builds without a target', () => {
    expect(resolveWorkshopDeploymentRequest(['build', 'vercel'], {})).toEqual({
      action: 'build',
      provider: 'vercel',
      target: null,
    });
  });

  it.each([
    [
      'missing internal build provider',
      ['build'],
      {},
      'provider',
    ],
    [
      'unknown provider',
      ['build', 'auto'],
      {},
      'provider',
    ],
    [
      'missing deployment target',
      ['deploy', 'cloudflare'],
      {},
      'arguments',
    ],
    [
      'unknown deployment target',
      ['publish', 'cloudflare', 'development'],
      {},
      'target',
    ],
    [
      'unknown internal build target',
      ['build'],
      {
        DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'cloudflare',
        DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET: 'development',
      },
      'target',
    ],
    [
      'extra build target',
      ['build', 'cloudflare', 'preview'],
      {},
      'arguments',
    ],
  ])('fails closed for %s', (_label, arguments_, environment, selection) => {
    expect(() => resolveWorkshopDeploymentRequest(arguments_, environment))
      .toThrow(selection);
  });
});
