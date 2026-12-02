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

/** A manifest the schema refuses, with an issue at `path`. */
function incompatibleAt(path: readonly (string | number)[]) {
  return { cause: { name: 'ZodError', issues: expect.arrayContaining([expect.objectContaining({ path })]) } };
}

describe('vinext patch contract', () => {
  afterEach(() => {
    if (temporaryDirectory) rmSync(temporaryDirectory, { recursive: true });
    temporaryDirectory = undefined;
  });

  it('accepts the installed package capabilities', async () => {
    await expect(verifyVinextPatches()).resolves.toMatchObject({
      package: 'vinext',
      packageVersion: '1.4.7',
    });
  });

  it('strips additive fields from the current manifest', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 21,
      ignored: true,
      data: {
        package: 'vinext',
        packageVersion: '1.4.7',
        capabilities: [
          'mounted-slot-prefetch-compatibility',
          'prefetch-interception-context',
          'route-group-interception-ownership',
          'active-request-scope-exit',
          'explicit-route-provider-cache-policy',
          'request-interception-cache-identity',
          'encoded-route-handler-cache-identity',
          'locale-independent-client-state',
          'optimistic-loading-route-identity',
          'empty-slot-cache-context',
          'external-history-restore-url-state',
          'contextual-loading-shell-cache-bypass',
          'request-owned-module-loads',
          'navigation-signal-tracing',
        ],
        ignored: true,
      },
    }))).resolves.toEqual({
      package: 'vinext',
      packageVersion: '1.4.7',
      capabilities: [
        'mounted-slot-prefetch-compatibility',
        'prefetch-interception-context',
        'route-group-interception-ownership',
        'active-request-scope-exit',
        'explicit-route-provider-cache-policy',
        'request-interception-cache-identity',
        'encoded-route-handler-cache-identity',
        'locale-independent-client-state',
        'optimistic-loading-route-identity',
        'empty-slot-cache-context',
        'external-history-restore-url-state',
        'contextual-loading-shell-cache-bypass',
        'request-owned-module-loads',
        'navigation-signal-tracing',
      ],
    });
  });

  it('rejects an incomplete patch capability set', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 21,
      data: {
        package: 'vinext',
        packageVersion: '1.4.7',
        capabilities: ['intercepted-slot-persistence'],
      },
    }))).rejects.toMatchObject(incompatibleAt(['data', 'capabilities']));
  });

  it('rejects the previous schema and vinext release', async () => {
    const data = await verifyVinextPatches();
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 20,
      data: { ...data, packageVersion: '1.4.3' },
    }))).rejects.toMatchObject({
      cause: { issues: expect.arrayContaining([
        expect.objectContaining({ path: ['schemaVersion'] }),
        expect.objectContaining({ path: ['data', 'packageVersion'] }),
      ]) },
    });
  });

  it('rejects an unknown future manifest', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 21,
      data: {},
    }))).rejects.toMatchObject(incompatibleAt(['data', 'package']));
  });
});
