import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { verifyVinextPatches } from './verify-vinext-patches';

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
      packageVersion: '1.0.0-beta.5',
    });
  });

  it('strips additive fields from the current manifest', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 5,
      ignored: true,
      data: {
        package: 'vinext',
        packageVersion: '1.0.0-beta.5',
        capabilities: [
          'app-rsc-static-cache-headers',
          'intercepted-slot-persistence',
          'mounted-slot-prefetch-compatibility',
          'prefetch-interception-context',
          'route-group-interception-ownership',
          'canonical-navigation-rsc-cacheability',
          'browser-route-manifest-projection',
        ],
        ignored: true,
      },
    }))).resolves.toEqual({
      package: 'vinext',
      packageVersion: '1.0.0-beta.5',
      capabilities: [
        'app-rsc-static-cache-headers',
        'intercepted-slot-persistence',
        'mounted-slot-prefetch-compatibility',
        'prefetch-interception-context',
        'route-group-interception-ownership',
        'canonical-navigation-rsc-cacheability',
        'browser-route-manifest-projection',
      ],
    });
  });

  it('rejects an incomplete patch capability set', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 5,
      data: {
        package: 'vinext',
        packageVersion: '1.0.0-beta.5',
        capabilities: ['intercepted-slot-persistence'],
      },
    }))).rejects.toThrow('capability manifest is incompatible');
  });

  it('rejects an unknown future manifest', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 6,
      data: {},
    }))).rejects.toThrow('capability manifest is incompatible');
  });
});
