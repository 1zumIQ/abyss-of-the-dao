import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import {
  assertWorkshopDeploymentManifest,
  resolveWorkshopDeploymentRequest,
  writeWorkshopDeploymentManifest,
} from './contracts';

describe('Workshop deployment selection', () => {
  const fingerprint = 'a'.repeat(64);
  const manifest = {
    provider: 'cloudflare',
    target: 'preview',
    buildConfigurationSha256: fingerprint,
  };

  async function manifestPath(): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), 'workshop-manifest-'));
    onTestFinished(() => rm(directory, { recursive: true, force: true }));
    return join(directory, 'workshop-deployment.json');
  }

  it('writes the configuration identity it later accepts', async () => {
    const path = await manifestPath();
    await writeWorkshopDeploymentManifest(path, 'cloudflare', 'preview', fingerprint);

    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(manifest);
    await expect(assertWorkshopDeploymentManifest(path, 'cloudflare', 'preview', fingerprint))
      .resolves.toBeUndefined();
  });

  it('fails closed for a manifest built with another configuration', async () => {
    const path = await manifestPath();
    await writeWorkshopDeploymentManifest(path, 'cloudflare', 'preview', fingerprint);
    // The guard throws plain operator errors; 'does not match' separates a stale
    // manifest from a missing one ('is unavailable').
    await expect(assertWorkshopDeploymentManifest(path, 'cloudflare', 'preview', 'b'.repeat(64)))
      .rejects.toThrow('does not match');
  });

  it.each([
    ['without a configuration identity', { provider: 'cloudflare', target: 'preview' }],
    ['with an unknown field', { ...manifest, futureField: true }],
    // A manifest written by an earlier build in its Envelope is regenerated.
    ['in an earlier build\'s Envelope', { schemaVersion: 1, data: manifest }],
  ])('fails closed for a stale manifest %s', async (_label, stale) => {
    const path = await manifestPath();
    await writeFile(path, JSON.stringify(stale));
    await expect(assertWorkshopDeploymentManifest(path, 'cloudflare', 'preview', fingerprint))
      .rejects.toThrow('does not match');
  });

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
      ['deploy', 'cloudflare', 'production'],
      {},
    )).toEqual({
      action: 'deploy',
      provider: 'cloudflare',
      target: 'production',
    });
  });

  it('supports provider-explicit standalone builds without a target', () => {
    expect(resolveWorkshopDeploymentRequest(['build', 'cloudflare'], {})).toEqual({
      action: 'build',
      provider: 'cloudflare',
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
      'retired Vercel provider',
      ['deploy', 'vercel', 'production'],
      {},
      'provider',
    ],
    [
      'retired Vercel internal build provider',
      ['build'],
      { DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'vercel' },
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
    // The operator error names the rejected selection input; there is no code.
    expect(() => resolveWorkshopDeploymentRequest(arguments_, environment))
      .toThrow(selection);
  });
});
