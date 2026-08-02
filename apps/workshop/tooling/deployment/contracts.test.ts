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

  it('supports provider- and target-explicit Workers Builds artifacts', () => {
    expect(resolveWorkshopDeploymentRequest(
      ['build', 'cloudflare', 'preview'],
      { DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'vercel' },
    )).toEqual({
      action: 'build',
      provider: 'cloudflare',
      target: 'preview',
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
    ['unknown build target', ['build', 'cloudflare', 'development'], {}, 'target'],
  ])('fails closed for %s', (_label, arguments_, environment, selection) => {
    expect(() => resolveWorkshopDeploymentRequest(arguments_, environment))
      .toThrow(selection);
  });
});
