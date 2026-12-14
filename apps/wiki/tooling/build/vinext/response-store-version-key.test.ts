// @vitest-environment node

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { Miniflare, type WorkerOptions } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The installed self-contained store facade, as both Workers call it for a
 * stored page. Workers Cache answers a HIT before `ResponseStoreBinding` runs,
 * so the edge lookup itself must name the Worker version: a Worker that shares
 * its cache across versions (`cache.cross_version_cache`) would otherwise serve
 * another version's page. Miniflare has no per-entrypoint cache, so the
 * binding stands in for the edge and reports the version key it was asked for.
 */
const PROBE = `
import { createWorkersResponseStore } from '@cloudflare/workers-response-store';

const store = createWorkersResponseStore({});
export const { CacheMetadata, ResponseStoreRevalidator } = store.entrypoints;
export class ResponseStoreBinding extends store.entrypoints.ResponseStoreBinding {
  fetch(request) {
    return Response.json({ versionKey: request.headers.get('Cloudflare-Workers-Version-Key') });
  }
}

export default {
  async fetch() {
    // A lookup built from a public request can carry any header a client sent.
    const lookup = new Request('https://page/v53/lore', { headers: { 'Cloudflare-Workers-Version-Key': 'forged' } });
    try {
      return await store.fetch(lookup);
    } catch (error) {
      return new Response(error.message, { status: 500 });
    }
  },
};
`;

let runtime: Miniflare;

beforeAll(async () => {
  const output = await build({
    bundle: true, format: 'esm', platform: 'browser', write: false, logLevel: 'silent',
    conditions: ['workerd', 'worker'], external: ['cloudflare:*', 'node:*'],
    stdin: {
      contents: PROBE, loader: 'js',
      resolveDir: realpathSync(fileURLToPath(new URL('../../../node_modules/@vinext/cloudflare', import.meta.url))),
    },
  });
  const worker = (name: string, env: NonNullable<WorkerOptions['config']['env']>): WorkerOptions => ({
    config: {
      name, compatibilityDate: '2026-10-12', compatibilityFlags: ['nodejs_compat'],
      manifest: { mainModule: 'probe.mjs', modules: { 'probe.mjs': { type: 'esm' as const, contents: output.outputFiles[0]!.text } } },
      exports: { ResponseStoreBinding: { type: 'worker' as const } },
      env,
    },
  });
  runtime = new Miniflare({
    cf: false, telemetry: { enabled: false },
    workers: [
      worker('versioned', { CF_VERSION_METADATA: { type: 'json', value: { id: 'version-b' } } }),
      worker('unversioned', {}),
    ],
  });
  await runtime.ready;
});

afterAll(async () => { await runtime?.dispose(); });

describe('Response Store edge lookup', () => {
  it('keys each stored-page lookup by the calling Worker version, whatever the request carried', async () => {
    const versioned = await runtime.getWorker('versioned');
    const response = await versioned.fetch('http://probe/');
    expect(await response.json()).toEqual({ versionKey: 'version-b' });
  });

  it('refuses a lookup without a Worker version before it reaches the cached binding', async () => {
    const unversioned = await runtime.getWorker('unversioned');
    const response = await unversioned.fetch('http://probe/');
    expect(response.status).toBe(500);
    expect(await response.text()).toContain('version_metadata');
  });
});
