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
      packageVersion: '1.4.3',
    });
  });

  it('strips additive fields from the current manifest', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 20,
      ignored: true,
      data: {
        package: 'vinext',
        packageVersion: '1.4.3',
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
          'interception-source-response-vary',
          'external-history-restore-url-state',
          'contextual-loading-shell-cache-bypass',
          'request-owned-module-loads',
          'navigation-signal-tracing',
        ],
        ignored: true,
      },
    }))).resolves.toEqual({
      package: 'vinext',
      packageVersion: '1.4.3',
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
        'interception-source-response-vary',
        'external-history-restore-url-state',
        'contextual-loading-shell-cache-bypass',
        'request-owned-module-loads',
        'navigation-signal-tracing',
      ],
    });
  });

  it('rejects an incomplete patch capability set', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 20,
      data: {
        package: 'vinext',
        packageVersion: '1.4.3',
        capabilities: ['intercepted-slot-persistence'],
      },
    }))).rejects.toMatchObject(incompatibleAt(['data', 'capabilities']));
  });

  it('rejects a stale installation of the previous vinext release', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 15,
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
      },
    }))).rejects.toMatchObject(incompatibleAt(['schemaVersion']));
  });

  it('rejects an unknown future manifest', async () => {
    await expect(verifyVinextPatches(writeManifest({
      schemaVersion: 20,
      data: {},
    }))).rejects.toMatchObject(incompatibleAt(['data', 'package']));
  });
});
