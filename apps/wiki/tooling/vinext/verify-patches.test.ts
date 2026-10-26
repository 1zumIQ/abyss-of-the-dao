import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { verifyVinextPatches } from './verify-patches';

let temporaryDirectory: string | undefined;

function writeManifest(input: unknown): string {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'daoyuan-vinext-patches-'));
  const path = join(temporaryDirectory, 'manifest.json');
  writeFileSync(path, JSON.stringify(input));
  return path;
}

describe('vinext patch contract', () => {
  afterEach(() => {
    if (temporaryDirectory) rmSync(temporaryDirectory, { recursive: true });
    temporaryDirectory = undefined;
  });

  it('accepts the installed package capabilities', async () => {
    await expect(verifyVinextPatches()).resolves.toMatchObject({
      package: 'vinext',
      packageVersion: '1.3.0',
    });
  });

  it('strips additive fields from the current manifest', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 15,
      ignored: true,
      data: {
        package: 'vinext',
        packageVersion: '1.3.0',
        capabilities: [
          'mounted-slot-prefetch-compatibility',
          'prefetch-interception-context',
          'route-group-interception-ownership',
          'active-request-scope-exit',
          'explicit-route-provider-cache-policy',
          'request-interception-cache-identity',
          'browser-search-params-identity',
          'encoded-route-handler-cache-identity',
          'context-free-rsc-cache',
          'locale-independent-client-state',
          'optimistic-loading-route-identity',
          'empty-slot-cache-context',
        ],
        ignored: true,
      },
    }))).resolves.toEqual({
      package: 'vinext',
      packageVersion: '1.3.0',
      capabilities: [
        'mounted-slot-prefetch-compatibility',
        'prefetch-interception-context',
        'route-group-interception-ownership',
        'active-request-scope-exit',
        'explicit-route-provider-cache-policy',
        'request-interception-cache-identity',
        'browser-search-params-identity',
        'encoded-route-handler-cache-identity',
        'context-free-rsc-cache',
        'locale-independent-client-state',
        'optimistic-loading-route-identity',
        'empty-slot-cache-context',
      ],
    });
  });

  it('rejects an incomplete patch capability set', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 15,
      data: {
        package: 'vinext',
        packageVersion: '1.3.0',
        capabilities: ['intercepted-slot-persistence'],
      },
    }))).rejects.toThrow('capability manifest is incompatible');
  });

  it('rejects a stale installation of the previous vinext release', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 14,
      data: {
        package: 'vinext',
        packageVersion: '1.1.0',
        capabilities: [
          'mounted-slot-prefetch-compatibility',
          'prefetch-interception-context',
          'route-group-interception-ownership',
          'browser-route-manifest-projection',
          'cache-control-no-transform',
          'active-request-scope-exit',
          'explicit-route-provider-cache-policy',
          'request-interception-cache-identity',
          'browser-search-params-identity',
          'encoded-route-handler-cache-identity',
          'context-free-rsc-cache',
          'locale-independent-client-state',
          'optimistic-loading-route-identity',
          'empty-slot-cache-context',
        ],
      },
    }))).rejects.toThrow('capability manifest is incompatible');
  });

  it('rejects an unknown future manifest', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 16,
      data: {},
    }))).rejects.toThrow('capability manifest is incompatible');
  });
});
