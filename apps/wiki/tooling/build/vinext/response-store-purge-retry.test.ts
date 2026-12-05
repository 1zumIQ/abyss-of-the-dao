// @vitest-environment node

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

/**
 * The Response Store both Workers install, with real SQLite `CacheMetadata`
 * and R2. Only the two provider boundaries are stand-ins: Workers Cache's edge
 * (`ctx.cache`, which Miniflare does not provide), whose acceptance the test
 * sets per request, and R2 writes from `CacheMetadata`, which the test can
 * refuse. The Durable Object and the entrypoints share this module, and with
 * it the faults the test sets.
 */
const PROBE_WORKER = `
import { createWorkersResponseStore } from '@cloudflare/workers-response-store';

const regenerate = async () => new Response('regenerated');
const store = createWorkersResponseStore({ regenerate });
const batchedStore = createWorkersResponseStore({ regenerate, purgeBatchWindow: 3600 });

const faults = { r2WritesFail: false, purge: 'accept', invalidate: 'accept', edgeAcceptsLeft: 0 };
let edgeRequests = [];

/** Answers after a short delay, so concurrent requests overlap. */
function edgeUpdate(operation, { tags }) {
  const accepted = faults.edgeAcceptsLeft > 0 ? (faults.edgeAcceptsLeft -= 1, true) : faults[operation] === 'accept';
  edgeRequests.push({ operation, tags, accepted });
  return new Promise((resolve) => {
    setTimeout(() => resolve(accepted
      ? { success: true, errors: [] }
      : { success: false, errors: [{ code: 1134, message: 'rate limited' }] }), 10);
  });
}

export class CacheMetadata extends store.entrypoints.CacheMetadata {
  constructor(ctx, env) {
    const bodies = new Proxy(env.CACHE_BODIES, {
      get(bucket, property) {
        if (property === 'put' && faults.r2WritesFail) return () => Promise.reject(new Error('R2 write refused'));
        const value = Reflect.get(bucket, property);
        return typeof value === 'function' ? value.bind(bucket) : value;
      },
    });
    super(ctx, { ...env, CACHE_BODIES: bodies });
  }
}

export class ResponseStoreBinding extends store.entrypoints.ResponseStoreBinding {
  constructor(ctx, env) {
    super(ctx, env);
    Object.defineProperty(ctx, 'cache', { configurable: true, value: {
      purge: (request) => edgeUpdate('purge', request),
      invalidate: (request) => edgeUpdate('invalidate', request),
    } });
  }
}

export const ResponseStoreRevalidator = store.entrypoints.ResponseStoreRevalidator;

const rejected = (error) => ({ rejected: true, name: error?.name });

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const input = request.method === 'POST' ? await request.json() : {};
    switch (request.method + ' ' + url.pathname) {
      case 'POST /edge':
        faults.purge = input.mode;
        faults.invalidate = input.invalidate ?? input.mode;
        faults.edgeAcceptsLeft = input.acceptFirst ?? 0;
        return Response.json(null);
      case 'POST /r2-writes':
        faults.r2WritesFail = input.fail;
        return Response.json(null);
      case 'GET /edge-requests': {
        const recorded = edgeRequests;
        edgeRequests = [];
        return Response.json(recorded);
      }
      case 'POST /put':
        for (const path of input.paths) {
          const stored = await store.put(new Request('https://probe.example' + path), new Response(input.body, {
            headers: { 'Cache-Control': 'public, max-age=3600', 'Cache-Tag': input.tag },
          }), { revalidator: input.revalidator });
          if (!stored.backingStoreUpdated) throw new Error('The response was not stored');
        }
        return Response.json(null);
      case 'POST /batched-invalidate':
        return Response.json(await batchedStore.invalidate({ tags: input.tags }));
      case 'POST /batched-purge':
        return Response.json(await batchedStore.purge(input.scope));
      case 'POST /purge':
        return Response.json(await Promise.all(input.scopes.map((scope) => store.purge(scope).catch(rejected))));
      case 'POST /invalidate':
        return Response.json(await store.invalidate({ tags: input.tags, expire: input.expire }).catch(rejected));
      case 'POST /read':
        return Response.json(await Promise.all(input.paths.map(async (path) => {
          const response = await store.fetch(new Request('https://probe.example' + path));
          await response.body?.cancel();
          return { status: response.status, store: response.headers.get('X-Workers-Response-Store') };
        })));
      default:
        return new Response(null, { status: 404 });
    }
  },
};
`;

const mutationSchema = z.object({ backingStoreUpdated: z.boolean(), edgePurgeAccepted: z.boolean() });
const outcomeSchema = z.union([mutationSchema, z.object({ rejected: z.literal(true), name: z.string() })]);
const edgeRequestsSchema = z.array(z.object({ operation: z.enum(['purge', 'invalidate']), tags: z.array(z.string()), accepted: z.boolean() }));
const readsSchema = z.array(z.object({ status: z.number(), store: z.string().nullable() }));

type EdgeRequests = z.infer<typeof edgeRequestsSchema>;

const fromProjectRoot = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

let bundle: string;
let runtime: Miniflare;

beforeAll(async () => {
  const output = await build({
    bundle: true, format: 'esm', platform: 'browser', write: false, logLevel: 'silent',
    conditions: ['workerd', 'worker'], external: ['cloudflare:*', 'node:*'],
    // Resolve the store from the adapter's own install, the copy both Workers ship.
    stdin: {
      contents: PROBE_WORKER, loader: 'js', sourcefile: 'probe.js',
      resolveDir: realpathSync(fromProjectRoot('node_modules/@vinext/cloudflare')),
    },
  });
  bundle = output.outputFiles[0]!.text;
}, 60_000);

// Settlement covers everything queued on the store's shard, so each test starts empty.
beforeEach(async () => {
  runtime = new Miniflare({
    cf: false,
    telemetry: { enabled: false },
    // The store logs every refused edge request; the tests refuse them on purpose and assert results.
    handleStructuredLogs: () => {},
    workers: [{
      config: {
        name: 'response-store-probe',
        compatibilityDate: '2026-10-12',
        compatibilityFlags: ['nodejs_compat'],
        manifest: { mainModule: 'probe.mjs', modules: { 'probe.mjs': { type: 'esm', contents: bundle } } },
        exports: {
          CacheMetadata: { type: 'durable-object', storage: 'sqlite' },
          ResponseStoreBinding: { type: 'worker' },
          ResponseStoreRevalidator: { type: 'worker' },
        },
        env: {
          CACHE_METADATA: { type: 'durable-object', worker: 'response-store-probe', exportName: 'CacheMetadata' },
          CACHE_BODIES: { type: 'r2', name: 'response-store-probe' },
          CF_VERSION_METADATA: { type: 'json', value: { id: 'probe-version' } },
        },
      },
    }],
  });
  await runtime.ready;
});

afterEach(async () => {
  await runtime.dispose();
});

async function probe(path: string, body?: unknown): Promise<unknown> {
  const response = await runtime.dispatchFetch(
    `http://probe${path}`,
    body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) },
  );
  if (!response.ok) throw new Error(`The probe answered ${response.status} for ${path}: ${await response.text()}`);
  return response.json();
}

async function metadataShard() {
  const [id] = await runtime.listDurableObjectIds('CacheMetadata');
  const namespace = await runtime.getDurableObjectNamespace('CACHE_METADATA');
  return namespace.get(namespace.idFromString(id!)) as unknown as { retryPendingTombstones(): Promise<boolean> };
}

const pagePaths = (tag: string, count: number) => Array.from({ length: count }, (_, index) => `/${tag}/${index}`);
/** `tag` is the stored responses' `Cache-Tag` header. */
const put = (tag: string, paths: readonly string[], body = 'original') => probe('/put', { tag, paths, body });
/** `acceptFirst` requests are accepted before `mode` applies. */
const setEdge = (mode: 'accept' | 'refuse', acceptFirst = 0) => probe('/edge', { mode, acceptFirst });
const setR2WritesFail = (fail: boolean) => probe('/r2-writes', { fail });
/**
 * A purge by tags covers its responses at the edge with those tags when their copies carry
 * them; one by path prefix keeps one edge tag per response.
 */
type PurgeScope = { tags: string[] } | { pathPrefixes: string[] };
const purgeScopes = async (...scopes: PurgeScope[]) => z.array(outcomeSchema).parse(await probe('/purge', { scopes }));
const purge = (...scopes: string[][]) => purgeScopes(...scopes.map((tags) => ({ tags })));
const batchedPurge = async (scope: PurgeScope) => outcomeSchema.parse(await probe('/batched-purge', { scope }));
const invalidate = async (tags: string[], expire: number) => outcomeSchema.parse(await probe('/invalidate', { tags, expire }));
const takeEdgeRequests = async () => edgeRequestsSchema.parse(await probe('/edge-requests'));
/** The distinct `status store` answers for reads of `paths`. */
const servedAs = async (paths: readonly string[]) =>
  new Set(readsSchema.parse(await probe('/read', { paths })).map(({ status, store }) => `${status} ${store}`));

const sentTags = (requests: EdgeRequests) => requests.flatMap(({ tags }) => tags);
const refusedTags = (requests: EdgeRequests) => sentTags(requests.filter(({ accepted }) => !accepted));
const acknowledged = (edgePurgeAccepted: boolean) => expect.objectContaining({ edgePurgeAccepted });

/**
 * `refusedTags` counts the tags of the first purge's refused edge requests. A single response
 * keeps its own edge tag under a tag purge too; the others purge by path prefix, which sends
 * one edge tag per response.
 */
type RefusedPurge = { name: string; stored: number; acceptFirst: number; refill: boolean; refusedTags: number; scope: PurgeScope };

const LORE_TAG: PurgeScope = { tags: ['lore'] };
const LORE_PREFIX: PurgeScope = { pathPrefixes: ['/lore/'] };

const refusedPurges: RefusedPurge[] = [
  { name: 'one response, every edge request refused', stored: 1, acceptFirst: 0, refill: false, refusedTags: 1, scope: LORE_TAG },
  { name: '101 responses, only the first edge request accepted', stored: 101, acceptFirst: 1, refill: false, refusedTags: 1, scope: LORE_PREFIX },
  { name: '401 responses, only the first 400 accepted', stored: 401, acceptFirst: 4, refill: false, refusedTags: 1, scope: LORE_PREFIX },
  { name: 'two responses, one stored again between the attempts', stored: 2, acceptFirst: 0, refill: true, refusedTags: 2, scope: LORE_PREFIX },
];

/** Stores responses under `lore` and purges them while the edge refuses; returns what was refused. */
async function purgeRefused({ stored, acceptFirst, refill, scope }: RefusedPurge) {
  const paths = pagePaths('lore', stored);
  await put('lore', paths);
  await setEdge('refuse', acceptFirst);
  const [first] = await purgeScopes(scope);
  const refused = refusedTags(await takeEdgeRequests());
  if (refill) await put('lore', paths.slice(0, 1), 'refilled');
  return { first, refused };
}

describe('Workers Response Store purge retries', () => {
  it.each(refusedPurges)(
    'acknowledges a same-scope retry only after resending the edge purges a refused call left queued ($name)',
    async (scenario) => {
      const { first, refused } = await purgeRefused(scenario);
      expect(first).toEqual(acknowledged(false));
      expect(refused).toHaveLength(scenario.refusedTags);
      await setEdge('accept');
      expect(await purgeScopes(scenario.scope)).toEqual([acknowledged(true)]);
      // Exactly the refused tags: accepted requests were recorded and are not sent again.
      expect(sentTags(await takeEdgeRequests()).sort()).toEqual([...refused].sort());
    },
  );

  it.each(refusedPurges)(
    'keeps a same-scope retry unacknowledged while the queued edge purge is still refused ($name)',
    async (scenario) => {
      const { first } = await purgeRefused(scenario);
      expect(first).toEqual(acknowledged(false));
      await setEdge('refuse');
      expect(await purgeScopes(scenario.scope)).toEqual([acknowledged(false)]);
    },
  );

  it('finishes R2 before returning a batched purge and retries only refused edge rows', async () => {
    const paths = pagePaths('lore', 101);
    await put('lore', paths);
    expect(await batchedPurge(LORE_PREFIX)).toEqual(acknowledged(true));
    await setEdge('refuse');
    expect(await batchedPurge(LORE_PREFIX)).toEqual(acknowledged(true));
    expect(await servedAs(paths)).toEqual(new Set(['404 MISS']));
    expect(await takeEdgeRequests()).toEqual([]);

    // Drive the scheduled flush now, then retry the one refused batch.
    const shard = await metadataShard();
    await setEdge('refuse', 1);
    await expect(shard.retryPendingTombstones()).rejects.toThrow();
    const refused = refusedTags(await takeEdgeRequests());
    expect(refused).toHaveLength(1);
    await setEdge('accept');
    expect(await shard.retryPendingTombstones()).toBe(false);
    expect(sentTags(await takeEdgeRequests())).toEqual(refused);
  });

  it('flushes queued invalidations even when the edge refuses purges', async () => {
    await put('removed', ['/gone']);
    await probe('/put', { tag: 'updated', paths: ['/stale'], body: 'original', revalidator: { id: 'page', args: [] } });
    await batchedPurge({ tags: ['removed'] });
    await probe('/batched-invalidate', { tags: ['updated'] });
    await probe('/edge', { mode: 'refuse', invalidate: 'accept' });

    const shard = await metadataShard();
    await expect(shard.retryPendingTombstones()).rejects.toThrow();
    const requests = await takeEdgeRequests();
    expect(requests).toEqual([
      { operation: 'purge', tags: [expect.any(String)], accepted: false },
      { operation: 'invalidate', tags: [expect.any(String)], accepted: true },
    ]);

    await setEdge('accept');
    expect(await shard.retryPendingTombstones()).toBe(false);
    expect(await takeEdgeRequests()).toEqual([{ ...requests[0], accepted: true }]);
  });

  it('tombstones a response whose R2 tombstone failed before acknowledging a retry', async () => {
    await put('lore', ['/r']);
    await setR2WritesFail(true);
    expect(await purge(['lore'])).toEqual([{ rejected: true, name: 'AggregateError' }]);
    await setR2WritesFail(false);
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(await servedAs(['/r'])).toEqual(new Set(['404 MISS']));
  });

  // R2 answers every edge miss, so an edge purge sent first would refill the edge with the purged body.
  it('purges the edge for a response only once its R2 tombstone is written', async () => {
    await put('lore', ['/r']);
    await setR2WritesFail(true);
    // The edge accepts throughout, so only the R2 tombstone can hold its purge back.
    expect(await purge(['lore'])).toEqual([{ rejected: true, name: 'AggregateError' }]);
    expect(await takeEdgeRequests()).toEqual([]);
    await setR2WritesFail(false);
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(await takeEdgeRequests()).toEqual([{ operation: 'purge', tags: [expect.any(String)], accepted: true }]);
  });

  it('sends no edge request once a retry has been acknowledged', async () => {
    await purgeRefused(refusedPurges[0]!);
    await setEdge('accept');
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    await takeEdgeRequests();
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(await takeEdgeRequests()).toEqual([]);
  });

  it.each([
    { name: 'path prefix', scope: (tag: string): PurgeScope => ({ pathPrefixes: [`/${tag}/`] }), sent: 120 },
    { name: 'tag', scope: (tag: string): PurgeScope => ({ tags: [tag] }), sent: 4 },
  ])('sends each queued edge tag once when purges by $name of one shard run concurrently', async ({ scope, sent: count }) => {
    const tags = ['lore', 'gallery', 'fortune', 'changelog'];
    for (const tag of tags) await put(tag, pagePaths(tag, 30));
    expect(await purgeScopes(...tags.map(scope))).toEqual(tags.map(() => acknowledged(true)));
    const sent = sentTags(await takeEdgeRequests());
    // Four scopes of 30 responses each: one edge tag per response, or each purge's own tag.
    expect(sent).toHaveLength(count);
    expect(new Set(sent).size).toBe(sent.length);
  });

  it('acknowledges a stale invalidation retry after resending the refused edge update', async () => {
    await put('lore', ['/s']);
    await setEdge('refuse');
    expect(await invalidate(['lore'], 600)).toEqual(acknowledged(false));
    const refused = refusedTags(await takeEdgeRequests());
    expect(refused).toHaveLength(1);
    await setEdge('accept');
    expect(await invalidate(['lore'], 600)).toEqual(acknowledged(true));
    expect(sentTags(await takeEdgeRequests())).toEqual(expect.arrayContaining(refused));
    expect(await servedAs(['/s'])).toEqual(new Set(['200 BLOB-STALE']));
  });

  // R2 answers every Workers Cache miss, so it must stop serving a fresh copy
  // even while the edge refuses, past the store's first 400-row batch too.
  it.each([
    { name: 'purge', update: async () => (await purge(['lore']))[0], served: '404 MISS' },
    { name: 'stale invalidation', update: () => invalidate(['lore'], 600), served: '200 BLOB-STALE' },
  ])('updates R2 for all 401 responses of a $name the edge refuses', async ({ update, served }) => {
    const paths = pagePaths('lore', 401);
    await put('lore', paths);
    await setEdge('refuse');
    expect(await update()).toEqual(acknowledged(false));
    expect(await servedAs(paths)).toEqual(new Set([served]));
  });

  it('sends no refused edge tag twice while a refused purge finishes its R2 updates', async () => {
    await put('lore', pagePaths('lore', 401));
    await setEdge('refuse');
    expect(await purgeScopes(LORE_PREFIX)).toEqual([acknowledged(false)]);
    const sent = sentTags(await takeEdgeRequests());
    expect(sent).not.toHaveLength(0);
    expect(new Set(sent).size).toBe(sent.length);
  });
});

// Workers Cache takes at most 100 tags per purge request, and a Worker's purges share the Free
// plan's rate limit (a burst of 25 requests, then 5 a minute). One edge tag per response let a
// Wiki refresh of a few thousand responses outrun it (#123).
describe('Workers Response Store purges by its own tags at the edge', () => {
  const tagPurge = (tags: string[], accepted = true) => ({ operation: 'purge', tags, accepted });

  it('purges the edge once by its own tag for 401 responses whose copies carry it', async () => {
    const paths = pagePaths('lore', 401);
    await put('lore', paths);
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore'])]);
    expect(await servedAs(paths)).toEqual(new Set(['404 MISS']));
  });

  // Only printable, comma-free tags reach the edge copy's Cache-Tag header.
  it('keeps one edge tag for each response whose copy does not carry the purge tag', async () => {
    await put('gallery', pagePaths('gallery', 101));
    await put('lore page', ['/a', '/b']);
    expect(await purge(['gallery', 'lore page'])).toEqual([acknowledged(true)]);
    const [covered, ...perResponse] = await takeEdgeRequests();
    expect(covered).toEqual(tagPurge(['gallery']));
    expect(sentTags(perResponse)).toHaveLength(2);
    expect(sentTags(perResponse)).not.toContain('lore page');
  });

  it.each([
    { name: 'the same tag', retry: () => purge(['lore']), retried: 0 },
    { name: 'another tag', retry: () => purge(['gallery']), retried: 1 },
  ])('resends a refused tag purge, not one tag per response, on a retry by $name', async ({ retry, retried }) => {
    await put('lore', pagePaths('lore', 101));
    await put('gallery', ['/gallery/0']);
    await setEdge('refuse');
    expect(await purge(['lore'])).toEqual([acknowledged(false)]);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore'], false)]);
    await setEdge('accept');
    expect(await retry()).toEqual([acknowledged(true)]);
    const [resent, ...rest] = await takeEdgeRequests();
    expect(resent).toEqual(tagPurge(['lore']));
    // A retry by another tag also sends that purge's single response under its own edge tag.
    expect(sentTags(rest)).toHaveLength(retried);
  });

  // R2 answers every edge miss, so a tag purge sent first would refill the edge with a purged body.
  it('sends a tag purge only once every response it covers has its R2 tombstone', async () => {
    const paths = pagePaths('lore', 101);
    await put('lore', paths);
    await setR2WritesFail(true);
    expect(await purge(['lore'])).toEqual([{ rejected: true, name: 'AggregateError' }]);
    expect(await takeEdgeRequests()).toEqual([]);
    await setR2WritesFail(false);
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore'])]);
    expect(await servedAs(paths)).toEqual(new Set(['404 MISS']));
  });

  it('sends a batched tag purge from the scheduled flush as one request', async () => {
    await put('lore', pagePaths('lore', 101));
    expect(await batchedPurge(LORE_TAG)).toEqual(acknowledged(true));
    expect(await takeEdgeRequests()).toEqual([]);
    const shard = await metadataShard();
    expect(await shard.retryPendingTombstones()).toBe(false);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore'])]);
  });

  it('gives a response stored again after a refused tag purge its own edge tag on the retry', async () => {
    const paths = pagePaths('lore', 3);
    await put('lore', paths);
    await setEdge('refuse');
    expect(await purge(['lore'])).toEqual([acknowledged(false)]);
    await takeEdgeRequests();
    await put('lore', paths.slice(0, 1), 'refilled');
    await setEdge('accept');
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    const [covered, ...perResponse] = await takeEdgeRequests();
    expect(covered).toEqual(tagPurge(['lore']));
    expect(sentTags(perResponse)).toHaveLength(1);
    expect(await servedAs(paths)).toEqual(new Set(['404 MISS']));
  });
});
