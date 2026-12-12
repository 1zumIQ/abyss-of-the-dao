// @vitest-environment node

import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { Miniflare, Response as MiniflareResponse } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// Each dispatch calls the installed public facade, which opens a new binding invocation.
// A host-side barrier holds a real R2 snapshot (or a PUT before submission). The
// response stream, conditional write, and SQLite reservation stay in workerd. The
// cases share one runtime, and each stores its own entry, which the dispatch names:
// a key's revisions, R2 object and isolate read cache are its own, and every edge
// purge is accepted, so no case leaves work queued for another.
const PROBE = `
import { createWorkersResponseStore } from '@cloudflare/workers-response-store';

const store = createWorkersResponseStore({});
export const { ResponseStoreRevalidator } = store.entrypoints;
function withBarrier(env, owner) {
  const bucket = env.CACHE_BODIES;
  const snapshot = async (method, key) => {
    const object = await bucket[method](key);
    await fetch('https://barrier/' + owner + '/' + method);
    return object;
  };
  return { ...env, CACHE_BODIES: {
    get: (key) => snapshot('get', key),
    head: (key) => snapshot('head', key),
    async put(...args) {
      await fetch('https://barrier/' + owner + '/put');
      return bucket.put(...args);
    },
  } };
}
export class CacheMetadata extends store.entrypoints.CacheMetadata {
  constructor(ctx, env) { super(ctx, withBarrier(env, 'metadata')); }
}
export class ResponseStoreBinding extends store.entrypoints.ResponseStoreBinding {
  constructor(ctx, env) {
    super(ctx, withBarrier(env, 'binding'));
    const accept = () => ({ success: true, errors: [] });
    Object.defineProperty(ctx, 'cache', { value: { purge: accept, invalidate: accept } });
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.searchParams.get('entry');
    const key = new Request('https://page' + path);
    switch (url.pathname) {
      case '/read': return store.fetch(key);
      case '/put': {
        const headers = new Headers({ 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=3600' });
        if (request.headers.has('X-Large')) headers.set('X-Large', request.headers.get('X-Large'));
        return Response.json(await store.put(key, new Response(request.body, { headers }), {
          coalesce: request.headers.has('X-Coalesce'),
        }));
      }
      case '/invalidate': return Response.json(await store.invalidate({ pathPrefixes: [path], expire: 3600 }));
      case '/purge': return Response.json(await store.purge({ pathPrefixes: [path] }));
    }
  },
};
`;

const largeHeader = 'h'.repeat(7500);
let bundle: string;
let runtime: Miniflare;
let barrier: { path: string; hold: () => Promise<void> } | undefined;
/** The running case's entry, which no other case stores. */
let entry: string;
let cases = 0;

const activeKey = () => 'runtime-cache/probe-version/r2-v2/' + createHash('sha256').update(entry).digest('hex') + '/active';

beforeAll(async () => {
  const output = await build({
    bundle: true, format: 'esm', platform: 'browser', write: false, logLevel: 'silent',
    conditions: ['workerd', 'worker'], external: ['cloudflare:*', 'node:*'],
    stdin: {
      contents: PROBE, loader: 'js',
      resolveDir: realpathSync(fileURLToPath(new URL('../../../node_modules/@vinext/cloudflare', import.meta.url))),
    },
  });
  bundle = output.outputFiles[0]!.text;
  runtime = new Miniflare({
    cf: false, telemetry: { enabled: false },
    workers: [{
      config: {
        name: 'store', compatibilityDate: '2026-10-12', compatibilityFlags: ['nodejs_compat'],
        manifest: { mainModule: 'probe.mjs', modules: { 'probe.mjs': { type: 'esm', contents: bundle } } },
        exports: {
          CacheMetadata: { type: 'durable-object', storage: 'sqlite' },
          ResponseStoreBinding: { type: 'worker' },
          ResponseStoreRevalidator: { type: 'worker' },
        },
        env: {
          CACHE_METADATA: { type: 'durable-object', worker: 'store', exportName: 'CacheMetadata' },
          CACHE_BODIES: { type: 'r2', name: 'bodies' },
          CF_VERSION_METADATA: { type: 'json', value: { id: 'probe-version' } },
        },
      },
      dev: {
        outboundService: {
          type: 'fetcher',
          async handler(request) {
            if (barrier?.path === new URL(request.url).pathname) {
              const { hold } = barrier;
              barrier = undefined;
              await hold();
            }
            return new MiniflareResponse(null);
          },
        },
      },
    }],
  });
  await runtime.ready;
});

afterAll(async () => { await runtime?.dispose(); });

beforeEach(() => {
  cases += 1;
  entry = `/case-${cases}/entry`;
});

const probeUrl = (path: string) => `http://probe/${path}?entry=${encodeURIComponent(entry)}`;
const read = () => runtime.dispatchFetch(probeUrl('read'));

async function mutate(path: string, body?: string, headers?: Record<string, string>) {
  const response = await runtime.dispatchFetch(probeUrl(path), { method: 'POST', body, headers });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

const put = (body: string, headers?: Record<string, string>) => mutate('put', body, headers);

async function whilePaused<T>(path: string, first: () => Promise<T>, overlapping: () => Promise<void>) {
  const gate = new EventTarget();
  const entered = once(gate, 'entered');
  barrier = {
    path,
    async hold() {
      const released = once(gate, 'release');
      gate.dispatchEvent(new Event('entered'));
      await released;
    },
  };
  const request = first();
  // Release the first invocation even when a regression makes the second wait on it.
  const deadline = AbortSignal.timeout(10_000);
  try {
    await Promise.race([
      entered.then(overlapping),
      request.then(() => { throw new Error('First invocation completed before release of ' + path); }),
      once(deadline, 'abort').then(() => { throw new Error('Timed out at R2 barrier ' + path); }),
    ]);
  } finally {
    barrier = undefined;
    gate.dispatchEvent(new Event('release'));
    await request;
  }
  return request;
}

describe('Response Store invocation and revision ownership', () => {
  it('answers a second same-key read while the first R2 miss is paused', async () => {
    const first = await whilePaused('/binding/get', read, async () => {
      expect((await read()).status).toBe(404);
    });
    expect(first.status).toBe(404);
  });

  it('publishes a second coalesced write while the first R2 PUT is paused', async () => {
    const options = { 'X-Coalesce': 'true' };
    await whilePaused('/binding/put', () => put('first', options), async () => {
      expect(await put('second', options)).toMatchObject({ backingStoreUpdated: true });
      expect(await (await read()).text()).toBe('second');
    });
    expect(await (await read()).text()).toBe('second');
  });

  it('keeps a completed fill visible after an older R2 miss returns', async () => {
    const miss = await whilePaused('/binding/get', read, async () => {
      await put('filled');
    });
    expect(miss.status).toBe(404);
    expect(await (await read()).text()).toBe('filled');
  });

  it('serves revision 3 after a revision 2 writer resumes against identical response bytes', async () => {
    await put('published');
    await whilePaused('/binding/head', () => put('intermediate'), async () => {
      await put('published');
    });
    const winner = await read();
    expect(winner.headers.get('X-Workers-Response-Store-Revision')).toBe('3');
    expect(await winner.text()).toBe('published');
  });

  it('keeps a newer fill fresh when a soft invalidation resumes with an older R2 snapshot', async () => {
    await put('published');
    await whilePaused('/metadata/get', () => mutate('invalidate'), async () => {
      await put('published');
    });
    const winner = await read();
    expect(winner.headers.get('X-Workers-Response-Store-Revision')).toBe('3');
    expect(winner.headers.get('X-Workers-Response-Store')).toBe('BLOB-FRESH');
    expect(await winner.text()).toBe('published');
  });

  it('keeps a later tombstone when a writer resumes against the ETag of an earlier tombstone', async () => {
    await put('first');
    await mutate('purge');
    await whilePaused('/binding/head', () => put('intermediate'), async () => {
      await put('refilled');
      await mutate('purge');
    });
    expect((await read()).status).toBe(404);
  });

  it('changes the R2 ETag on soft invalidation and preserves body-prefixed response headers', async () => {
    const payload = 'published'.repeat(32_768);
    await put(payload, { 'X-Large': largeHeader });
    const bucket = await runtime.getR2Bucket('CACHE_BODIES');
    const fresh = await bucket.head(activeKey());
    await mutate('invalidate');
    const stale = await read();
    expect((await bucket.head(activeKey()))?.etag).not.toBe(fresh?.etag);
    expect(stale.headers.get('X-Workers-Response-Store')).toBe('BLOB-STALE');
    expect(stale.headers.get('X-Large')).toBe(largeHeader);
    expect(await stale.text()).toBe(payload);
  });

  it.each(['unmarked', 'truncated'])('treats %s R2 objects as refillable cache misses', async (condition) => {
    await put('original');
    const bucket = await runtime.getR2Bucket('CACHE_BODIES');
    const customMetadata = { ...(await bucket.head(activeKey()))!.customMetadata };
    if (condition === 'unmarked') delete customMetadata.revisionPrefix;
    await bucket.put(activeKey(), condition === 'unmarked' ? 'unmarked payload' : new Uint8Array(7), { customMetadata });

    expect((await read()).status).toBe(404);
    await mutate('invalidate');
    expect((await bucket.head(activeKey()))?.customMetadata?.tombstoned).toBe('1');
    await put('refilled');
    expect((await bucket.head(activeKey()))?.customMetadata?.revisionPrefix).toBe('1');
    expect(await (await read()).text()).toBe('refilled');
  });
});
