import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  assertWorkshopDeploymentManifest,
  resolveWorkshopDeploymentRequest,
  writeWorkshopDeploymentManifest,
} from './contracts';

describe('Workshop deployment selection', () => {
  it('writes the current v1 configuration identity and fails closed for stale manifests', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'workshop-manifest-'));
    const path = join(directory, 'workshop-deployment.json');
    const fingerprint = 'a'.repeat(64);
    try {
      await writeWorkshopDeploymentManifest(
        path,
        'cloudflare',
        'preview',
        fingerprint,
      );
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
        schemaVersion: 1,
        data: {
          provider: 'cloudflare',
          target: 'preview',
          buildConfigurationSha256: fingerprint,
        },
      });
      await expect(assertWorkshopDeploymentManifest(
        path,
        'cloudflare',
        'preview',
        fingerprint,
      )).resolves.toBeUndefined();
      await expect(assertWorkshopDeploymentManifest(
        path,
        'cloudflare',
        'preview',
        'b'.repeat(64),
      )).rejects.toThrow('does not match');

      await writeFile(path, JSON.stringify({
        schemaVersion: 1,
        provider: 'cloudflare',
        target: 'preview',
      }));
      await expect(assertWorkshopDeploymentManifest(
        path,
        'cloudflare',
        'preview',
        fingerprint,
      )).rejects.toThrow('does not match');

      await writeFile(path, JSON.stringify({
        schemaVersion: 1,
        data: {
          provider: 'cloudflare',
          target: 'preview',
          buildConfigurationSha256: fingerprint,
          futureField: true,
        },
      }));
      await expect(assertWorkshopDeploymentManifest(
        path,
        'cloudflare',
        'preview',
        fingerprint,
      )).rejects.toThrow('does not match');

      await writeFile(path, JSON.stringify({ schemaVersion: 2, data: {} }));
      await expect(assertWorkshopDeploymentManifest(
        path,
        'cloudflare',
        'preview',
        fingerprint,
      )).rejects.toThrow('does not match');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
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
