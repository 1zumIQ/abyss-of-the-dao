// @vitest-environment node

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as z from 'zod';

/**
 * The Response Store both Workers install, with real SQLite `CacheMetadata`
 * and R2. Only the two provider boundaries are stand-ins. Workers Cache's edge
 * (`ctx.cache`, which Miniflare does not provide) is a model: it keeps a copy of
 * each successful `ResponseStoreBinding.fetch()` response under its path with
 * that response's `Cache-Tag`, evicts copies by tag when it accepts a purge or
 * invalidation, and accepts or refuses each request as the test sets. R2 writes
 * from `CacheMetadata` can be refused, for every object or for one path. The
 * Durable Object and the entrypoints share this module, and with it the faults
 * and the edge model.
 *
 * The cases share one runtime, and each has its own namespace: a version ID,
 * under which the store keeps its own metadata shard and R2 prefix, with its
 * own faults and edge model. The store settles everything queued on a shard,
 * so a shared shard would let one case settle another's refused work; a
 * namespace keeps every case's queue its own, including the work a finished
 * case's alarm or background revalidation sends later. Every edge request
 * names its namespace: the store's binding calls carry it as their version ID,
 * and `CacheMetadata` passes on the one in its own name.
 */
const PROBE_WORKER = `
import { exports } from 'cloudflare:workers';
import { createWorkersResponseStore } from '@cloudflare/workers-response-store';

const namespaces = new Map();
/** The faults and the edge model's requests and copies of one namespace, created empty on first use. */
function stateOf(namespace) {
  let state = namespaces.get(namespace);
  if (state === undefined) {
    state = {
      faults: {
        r2WritesFail: false, r2FailingKeys: [], purge: 'accept', invalidate: 'accept', edgeAcceptsLeft: 0,
        tagPurgeGate: undefined, loseTagPurgeAnswer: false, regenerateHeaders: {},
      },
      edgeRequests: [],
      /** Each path's cached copy and the lowercase tags it carries. */
      edgeCopies: new Map(),
    };
    namespaces.set(namespace, state);
  }
  return state;
}

/** The store names its metadata shard \`<version ID>:<storage layout>\`. */
const shardNamespace = (ctx) => ctx.id.name.split(':')[0];
/** Edge requests from a binding without a namespace; every probe fails while there is one. */
const unattributed = [];

// The revalidator's arguments carry the namespace, which the probe adds when it stores a response.
const regenerate = async ({ args: [namespace] }) => new Response('regenerated', { headers: stateOf(namespace).faults.regenerateHeaders });
const { entrypoints } = createWorkersResponseStore({ regenerate });
/**
 * The binding invocation the store's facade opens, with the namespace as its version ID, as the
 * Response Store service's client passes one.
 */
const storeOf = (namespace, purgeBatchWindow) => exports.ResponseStoreBinding({ props: { versionId: namespace, purgeBatchWindow } });

const keyHashOf = async (path) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path)))]
  .map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** Evict on acceptance, even when the test holds the acknowledgement. */
async function edgeUpdate({ faults, edgeRequests, edgeCopies }, operation, { tags }) {
  const accepted = faults.edgeAcceptsLeft > 0 ? (faults.edgeAcceptsLeft -= 1, true) : faults[operation] === 'accept';
  edgeRequests.push({ operation, tags, accepted });
  if (accepted) {
    const purged = new Set(tags.map((tag) => tag.toLowerCase()));
    for (const [path, copyTags] of edgeCopies) if (copyTags.some((tag) => purged.has(tag))) edgeCopies.delete(path);
  }
  if (faults.tagPurgeGate) {
    faults.tagPurgeGate.sent.resolve();
    await faults.tagPurgeGate.requeued.promise;
  }
  return accepted
    ? { success: true, errors: [] }
    : { success: false, errors: [{ code: 1134, message: 'rate limited' }] };
}

export class CacheMetadata extends entrypoints.CacheMetadata {
  constructor(ctx, env) {
    const { faults } = stateOf(shardNamespace(ctx));
    const bodies = new Proxy(env.CACHE_BODIES, {
      get(bucket, property) {
        if (property === 'put') return (key, ...rest) => faults.r2WritesFail || faults.r2FailingKeys.some((hash) => key.includes(hash))
          ? Promise.reject(new Error('R2 write refused'))
          : bucket.put(key, ...rest);
        const value = Reflect.get(bucket, property);
        return typeof value === 'function' ? value.bind(bucket) : value;
      },
    });
    super(ctx, { ...env, CACHE_BODIES: bodies });
  }

  /** The binding the shard sends its edge purges through, which the shard's namespace names. */
  getR2TombstoneEdgePurger() {
    return this.ctx.exports.ResponseStoreBinding({ props: { versionId: shardNamespace(this.ctx) } });
  }

  // Settlement waits behind the in-flight purge. Release it only once the
  // second purge has actually reserved the refilled revision on this shard.
  async purgeMatching(options, ...args) {
    const reservation = await super.purgeMatching(options, ...args);
    if (options.pathPrefixes) stateOf(shardNamespace(this.ctx)).faults.tagPurgeGate?.requeued.resolve();
    return reservation;
  }

  /** Records a migration as code this patch was not ported to would. */
  recordForeignMigration({ upstream, patch }) {
    if (upstream !== undefined) this.ctx.storage.sql.exec('INSERT INTO metadata_schema_migrations (version) VALUES (?)', upstream);
    if (patch !== undefined) this.ctx.storage.sql.exec('INSERT INTO daoyuan_patch_migrations (name) VALUES (?)', patch);
  }

  /** Marks the stored revision as one written before revisions stored their edge tags. */
  forgetDurableEdgeTags(cacheKey) {
    this.ctx.storage.sql.exec('UPDATE entries SET daoyuan_durable_edge_tags_revision = NULL WHERE cache_key = ?', cacheKey);
  }

  /** The revision the patch last published with stored edge tags for \`cacheKey\`. */
  durableEdgeTagsRevision(cacheKey) {
    return this.ctx.storage.sql.exec('SELECT daoyuan_durable_edge_tags_revision AS revision FROM entries WHERE cache_key = ?', cacheKey).one().revision;
  }

  /** Leaves the mark naming \`revision\`, as a build that does not know the column does when it publishes. */
  keepDurableEdgeTagsRevision(cacheKey, revision) {
    this.ctx.storage.sql.exec('UPDATE entries SET daoyuan_durable_edge_tags_revision = ? WHERE cache_key = ?', revision, cacheKey);
  }

  /** Removes the patch's schema, leaving the storage upstream 1.2.1 writes. */
  revertToUpstreamSchema() {
    this.ctx.storage.sql.exec(\`
      DROP INDEX daoyuan_pending_r2_tombstones_edge_tag;
      ALTER TABLE pending_r2_tombstones DROP COLUMN daoyuan_edge_tag_sequence;
      ALTER TABLE pending_r2_tombstones DROP COLUMN daoyuan_r2_failures;
      ALTER TABLE entries DROP COLUMN daoyuan_durable_edge_tags_revision;
      DROP TABLE daoyuan_edge_tag_purges;
      DROP TABLE daoyuan_patch_migrations;
    \`);
  }
}

export class ResponseStoreBinding extends entrypoints.ResponseStoreBinding {
  constructor(ctx, env) {
    super(ctx, env);
    const namespace = ctx.props?.versionId;
    const update = (operation) => (request) => {
      if (namespace !== undefined) return edgeUpdate(stateOf(namespace), operation, request);
      unattributed.push({ operation, tags: request.tags });
      return Promise.resolve({ success: false, errors: [{ code: 0, message: 'no namespace' }] });
    };
    Object.defineProperty(ctx, 'cache', { configurable: true, value: { purge: update('purge'), invalidate: update('invalidate') } });
  }

  async fetch(request) {
    const response = await super.fetch(request);
    if (response.status === 200) {
      const tags = (response.headers.get('Cache-Tag') ?? '').split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean);
      stateOf(this.ctx.props.versionId).edgeCopies.set(new URL(request.url).pathname, tags);
    }
    return response;
  }

  /** With \`loseTagPurgeAnswer\`, the edge accepts the next tag purge but its answer never arrives. */
  async purgeEdgeTags(tags) {
    const accepted = await super.purgeEdgeTags(tags);
    const { faults } = stateOf(this.ctx.props?.versionId);
    if (accepted && faults.loseTagPurgeAnswer) {
      faults.loseTagPurgeAnswer = false;
      throw new Error('The tag purge answer was lost');
    }
    return accepted;
  }
}

export const { ResponseStoreRevalidator } = entrypoints;

const rejected = (error) => ({ rejected: true, name: error?.name });

async function put(store, namespace, { path, tag, body = 'original', revalidator, cacheControl = 'public, max-age=3600', headers = {} }) {
  const stored = await store.put(new Request('https://probe.example' + path), new Response(body, {
    headers: { ...headers, 'Cache-Control': cacheControl, 'Cache-Tag': tag },
  }), { revalidator: revalidator && { ...revalidator, args: [namespace, ...revalidator.args] } });
  if (!stored.backingStoreUpdated) throw new Error('The response was not stored');
}

async function read(store, path) {
  const response = await store.fetch(new Request('https://probe.example' + path));
  return { status: response.status, store: response.headers.get('X-Workers-Response-Store'), body: await response.text() };
}

/** The R2 key of \`path\`'s active revision in \`namespace\`, listed with its custom metadata. */
async function activeObject(env, namespace, path) {
  const keyHash = await keyHashOf(path);
  const { objects } = await env.CACHE_BODIES.list({ prefix: 'runtime-cache/' + namespace + '/', include: ['customMetadata'] });
  return objects.find(({ key }) => key.endsWith('/' + keyHash + '/active'));
}

export default {
  async fetch(request, env) {
    if (unattributed.length > 0) return new Response('Edge requests without a namespace: ' + JSON.stringify(unattributed), { status: 500 });
    const namespace = request.headers.get('X-Probe-Namespace');
    if (namespace === null || namespace.includes(':')) return new Response('A probe names its namespace', { status: 400 });
    const state = stateOf(namespace);
    const { faults } = state;
    const store = storeOf(namespace);
    const url = new URL(request.url);
    const input = request.method === 'POST' ? await request.json() : {};
    switch (request.method + ' ' + url.pathname) {
      case 'POST /edge':
        faults.purge = input.mode;
        faults.invalidate = input.invalidate ?? input.mode;
        faults.edgeAcceptsLeft = input.acceptFirst ?? 0;
        faults.loseTagPurgeAnswer = input.loseTagPurgeAnswer ?? false;
        return Response.json(null);
      case 'POST /r2-writes':
        faults.r2WritesFail = input.fail;
        faults.r2FailingKeys = await Promise.all((input.failingPaths ?? []).map(keyHashOf));
        return Response.json(null);
      case 'POST /regenerate-headers':
        faults.regenerateHeaders = input.headers;
        return Response.json(null);
      case 'GET /edge-requests': {
        const recorded = state.edgeRequests;
        state.edgeRequests = [];
        return Response.json(recorded);
      }
      case 'POST /edge-copies':
        return Response.json(Object.fromEntries(input.paths.filter((path) => state.edgeCopies.has(path)).map((path) => [path, state.edgeCopies.get(path)])));
      case 'POST /put':
        for (const path of input.paths) await put(store, namespace, { ...input, path });
        return Response.json(null);
      case 'POST /put-each':
        for (const response of input.responses) await put(store, namespace, response);
        return Response.json(null);
      case 'POST /r2-metadata-keys': {
        const object = await activeObject(env, namespace, input.path);
        return Response.json(Object.keys(object.customMetadata ?? {}).sort());
      }
      // Rewrites a stored revision's R2 object as one written before revisions stored their edge tags.
      case 'POST /forget-r2-edge-tags': {
        const { key } = await activeObject(env, namespace, input.path);
        const object = await env.CACHE_BODIES.get(key);
        const { daoyuanEdgeTags, ...customMetadata } = object.customMetadata;
        if (daoyuanEdgeTags === undefined) throw new Error('The revision stored no edge tags to forget');
        await env.CACHE_BODIES.put(key, await object.arrayBuffer(), { customMetadata });
        return Response.json(null);
      }
      case 'POST /batched-invalidate':
        return Response.json(await storeOf(namespace, 3600).invalidate({ tags: input.tags }));
      case 'POST /batched-purge':
        return Response.json(await storeOf(namespace, 3600).purge(input.scope));
      case 'POST /purge':
        return Response.json(await Promise.all(input.scopes.map((scope) => store.purge(scope).catch(rejected))));
      // While the tag purge's edge request is in flight, stores \`path\` again, reads it, and purges it by path.
      case 'POST /purge-requeued-in-flight': {
        const gate = { sent: Promise.withResolvers(), requeued: Promise.withResolvers() };
        faults.tagPurgeGate = gate;
        const tagPurge = store.purge({ tags: input.tags }).catch(rejected);
        try {
          await gate.sent.promise;
          await put(store, namespace, { path: input.path, tag: input.tag, body: 'refilled' });
          await read(store, input.path);
          const pathPurge = store.purge({ pathPrefixes: [input.path] }).catch(rejected);
          return Response.json(await Promise.all([tagPurge, pathPurge]));
        } finally {
          gate.requeued.resolve();
          faults.tagPurgeGate = undefined;
        }
      }
      case 'POST /invalidate':
        return Response.json(await store.invalidate({ tags: input.tags, expire: input.expire }).catch(rejected));
      case 'POST /read':
        return Response.json(await Promise.all(input.paths.map((path) => read(store, path))));
      default:
        return new Response(null, { status: 404 });
    }
  },
};
`;

const mutationSchema = z.object({ backingStoreUpdated: z.boolean(), edgePurgeAccepted: z.boolean() });
const outcomeSchema = z.union([mutationSchema, z.object({ rejected: z.literal(true), name: z.string() })]);
const edgeRequestsSchema = z.array(z.object({ operation: z.enum(['purge', 'invalidate']), tags: z.array(z.string()), accepted: z.boolean() }));
const readsSchema = z.array(z.object({ status: z.number(), store: z.string().nullable(), body: z.string() }));

type EdgeRequests = z.infer<typeof edgeRequestsSchema>;

const fromProjectRoot = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

let bundle: string;
/** The runtime the cases share; the restart cases start their own. */
let shared: Miniflare;
/** The runtime the running case probes. */
let runtime: Miniflare;
/** The running case's namespace, which no other case uses. */
let namespace: string;
let cases = 0;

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
  shared = new Miniflare(runtimeOptions());
  await shared.ready;
}, 60_000);

afterAll(async () => {
  await shared?.dispose();
});

// Settlement covers everything queued on the store's shard, so each case starts in a namespace of its own.
beforeEach(() => {
  runtime = shared;
  cases += 1;
  namespace = `case-${cases}`;
});

/** A restart with the same options keeps the store's Durable Object and R2 data. */
function runtimeOptions(): ConstructorParameters<typeof Miniflare>[0] {
  return {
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
  };
}

/**
 * workerd closes a keep-alive connection 5 s after the last request on it arrived, counted on an
 * event-loop clock that the Durable Object and R2 work of a request does not advance. A request
 * that runs past 5 s, as the 401-response ones do on a busy CI runner, therefore has its
 * connection closed as soon as it is answered, and the next probe reused on it fails with
 * "other side closed". Each probe opens its own connection.
 */
const probeHeaders = () => ({ 'Connection': 'close', 'X-Probe-Namespace': namespace });

async function probe(path: string, body?: unknown): Promise<unknown> {
  const response = await runtime.dispatchFetch(
    `http://probe${path}`,
    body === undefined ? { headers: probeHeaders() } : { method: 'POST', headers: probeHeaders(), body: JSON.stringify(body) },
  );
  if (!response.ok) throw new Error(`The probe answered ${response.status} for ${path}: ${await response.text()}`);
  return response.json();
}

/** The store's one metadata shard for a version ID, named for it and the store's storage layout. */
async function metadataShard() {
  const shards = await runtime.getDurableObjectNamespace('CACHE_METADATA');
  return shards.get(shards.idFromName(`${namespace}:r2-v2`)) as unknown as {
    retire(id: string): Promise<string>;
    retryPendingTombstones(): Promise<boolean>;
    forgetDurableEdgeTags(cacheKey: string): Promise<void>;
    durableEdgeTagsRevision(cacheKey: string): Promise<number | null>;
    keepDurableEdgeTagsRevision(cacheKey: string, revision: number | null): Promise<void>;
    revertToUpstreamSchema(): Promise<void>;
    recordForeignMigration(migration: { upstream?: number; patch?: string }): Promise<void>;
  };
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
const read = async (paths: readonly string[]) => readsSchema.parse(await probe('/read', { paths }));
const servedAs = async (paths: readonly string[]) => new Set((await read(paths)).map(({ status, store }) => `${status} ${store}`));

/** The edge model's copies among `paths`, with the lowercase tags each carries. */
const edgeCopies = async (paths: readonly string[]) =>
  z.record(z.string(), z.array(z.string())).parse(await probe('/edge-copies', { paths }));
const putEach = (responses: { path: string; tag: string }[]) => probe('/put-each', { responses });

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

it('defers retirement until edge work settles, then supports replay and a cold refill', async () => {
  const paths = ['/retire'];
  await put('retire', paths);
  const shard = await metadataShard();
  expect(await shard.retire('another-version')).toBe('protected');
  await setEdge('refuse');
  await purge(['retire']);
  expect(await shard.retire(namespace)).toBe('busy');
  await setEdge('accept');
  await shard.retryPendingTombstones();
  const bucket = await runtime.getR2Bucket('CACHE_BODIES');
  const page = await bucket.list({ prefix: 'runtime-cache/' + namespace + '/' });
  await bucket.delete(page.objects.map(({ key }) => key));
  expect(await shard.retire(namespace)).toBe('retired');
  expect(await shard.retire(namespace)).toBe('absent');
  await put('retire', paths, 'refilled');
  expect(await read(paths)).toEqual([expect.objectContaining({ body: 'refilled' })]);
});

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
// Wiki refresh of a few thousand responses outrun it (#123). The edge model keeps each copy the
// binding serves with its Cache-Tag, so these cases check which copies a purge leaves behind.
describe('Workers Response Store purges by its own tags at the edge', () => {
  const tagPurge = (tags: string[], accepted = true) => ({ operation: 'purge', tags, accepted });

  it('purges every copy filled on a miss once by its own tag for 401 responses', async () => {
    const paths = pagePaths('lore', 401);
    await put('lore', paths);
    await servedAs(paths);
    expect(Object.values(await edgeCopies(paths))).toEqual(paths.map(() => expect.arrayContaining(['lore'])));
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore'])]);
    expect(await edgeCopies(paths)).toEqual({});
    expect(await servedAs(paths)).toEqual(new Set(['404 MISS']));
  });

  it('purges copies a regeneration filled by its own tag', async () => {
    const paths = pagePaths('lore', 2);
    // Stored already as old as its max-age (`Age` counts on the store's own clock), without
    // stale-while-revalidate, so the first read regenerates and serves the new revision.
    await probe('/put', {
      tag: 'lore', paths, body: 'original', revalidator: { id: 'page', args: [] }, cacheControl: 'public, max-age=1', headers: { Age: '1' },
    });
    await probe('/regenerate-headers', { headers: { 'Cache-Control': 'public, max-age=3600', 'Cache-Tag': 'lore' } });
    expect(await read(paths)).toEqual(paths.map(() => ({ status: 200, store: 'BLOB-FRESH', body: 'regenerated' })));
    expect(Object.values(await edgeCopies(paths))).toEqual(paths.map(() => expect.arrayContaining(['lore'])));
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore'])]);
    expect(await edgeCopies(paths)).toEqual({});
  });

  it('keeps one edge tag for a revision written before revisions stored their edge tags', async () => {
    const paths = pagePaths('lore', 101);
    await put('lore', [...paths, '/old']);
    await probe('/forget-r2-edge-tags', { path: '/old' });
    await (await metadataShard()).forgetDurableEdgeTags('/old');
    await servedAs([...paths, '/old']);
    // An object without stored tags reads as having none.
    expect((await edgeCopies(['/old']))['/old']).toHaveLength(1);
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    const [covered, ...perResponse] = await takeEdgeRequests();
    expect(covered).toEqual(tagPurge(['lore']));
    expect(sentTags(perResponse)).toHaveLength(1);
    expect(await edgeCopies([...paths, '/old'])).toEqual({});
  });

  // A build that predates the column publishes without stored tags and leaves the mark alone.
  it('keeps one edge tag for a revision another build published over a marked one', async () => {
    const paths = pagePaths('lore', 101);
    await put('lore', [...paths, '/old']);
    const shard = await metadataShard();
    const marked = await shard.durableEdgeTagsRevision('/old');
    await put('lore', ['/old'], 'republished');
    await probe('/forget-r2-edge-tags', { path: '/old' });
    await shard.keepDurableEdgeTagsRevision('/old', marked);
    await servedAs([...paths, '/old']);
    expect((await edgeCopies(['/old']))['/old']).toHaveLength(1);
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    const [covered, ...perResponse] = await takeEdgeRequests();
    expect(covered).toEqual(tagPurge(['lore']));
    expect(sentTags(perResponse)).toHaveLength(1);
    expect(await edgeCopies([...paths, '/old'])).toEqual({});
  });

  // A stale rewrite keeps the R2 object's metadata, and with it the stored tags.
  it('still covers responses whose marked revision a stale invalidation rewrote', async () => {
    const paths = pagePaths('lore', 101);
    await probe('/put', { tag: 'lore', paths, body: 'original', revalidator: { id: 'page', args: [] } });
    expect(await invalidate(['lore'], 600)).toEqual(acknowledged(true));
    await takeEdgeRequests();
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore'])]);
  });

  // Past the store's metadata budget, response headers and edge tags move into the object's prefix.
  it('purges copies filled from objects that keep their tags in the metadata prefix', async () => {
    const paths = pagePaths('lore', 2);
    await probe('/put', { tag: 'lore', paths, body: 'original', headers: { 'X-Large': 'x'.repeat(7_500) } });
    expect(await probe('/r2-metadata-keys', { path: paths[0] })).toEqual(expect.arrayContaining(['responseMetadataBytes']));
    expect(await probe('/r2-metadata-keys', { path: paths[0] })).not.toContain('daoyuanEdgeTags');
    await servedAs(paths);
    expect(Object.values(await edgeCopies(paths))).toEqual(paths.map(() => expect.arrayContaining(['lore'])));
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore'])]);
    expect(await edgeCopies(paths)).toEqual({});
  });

  it('keeps one edge tag for each response whose copy does not carry the purge tag', async () => {
    const gallery = pagePaths('gallery', 101);
    await put('gallery', gallery);
    await put('lore page', ['/a', '/b']);
    await servedAs([...gallery, '/a', '/b']);
    expect(await purge(['gallery', 'lore page'])).toEqual([acknowledged(true)]);
    const [covered, ...perResponse] = await takeEdgeRequests();
    expect(covered).toEqual(tagPurge(['gallery']));
    expect(sentTags(perResponse)).toHaveLength(2);
    expect(sentTags(perResponse)).not.toContain('lore page');
    expect(await edgeCopies([...gallery, '/a', '/b'])).toEqual({});
  });

  it.each([
    { name: 'the same tag', retry: () => purge(['lore']), retried: 0 },
    { name: 'another tag', retry: () => purge(['gallery']), retried: 1 },
  ])('resends a refused tag purge, not one tag per response, on a retry by $name', async ({ retry, retried }) => {
    const paths = pagePaths('lore', 101);
    await put('lore', paths);
    await put('gallery', ['/gallery/0']);
    await servedAs([...paths, '/gallery/0']);
    await setEdge('refuse');
    expect(await purge(['lore'])).toEqual([acknowledged(false)]);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore'], false)]);
    expect(Object.keys(await edgeCopies(paths))).toHaveLength(101);
    await setEdge('accept');
    expect(await retry()).toEqual([acknowledged(true)]);
    const [resent, ...rest] = await takeEdgeRequests();
    expect(resent).toEqual(tagPurge(['lore']));
    // A retry by another tag also sends that purge's single response under its own edge tag.
    expect(sentTags(rest)).toHaveLength(retried);
    expect(await edgeCopies(paths)).toEqual({});
  });

  // The edge accepted the request, but the object never learned it, as when it restarts first.
  it('resends a tag purge whose acceptance was not recorded', async () => {
    const paths = pagePaths('lore', 101);
    await put('lore', paths);
    await servedAs(paths);
    await probe('/edge', { mode: 'accept', loseTagPurgeAnswer: true });
    // A failed edge call rejects the purge, as it does for one tag per response.
    expect(await purge(['lore'])).toEqual([{ rejected: true, name: 'AggregateError' }]);
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore']), tagPurge(['lore'])]);
    expect(await edgeCopies(paths)).toEqual({});
  });

  // R2 answers every edge miss, so a tag purge sent first would refill the edge with a purged body.
  it('sends a tag purge only once every response it covers has its R2 tombstone', async () => {
    const paths = pagePaths('lore', 101);
    await put('lore', paths);
    await servedAs(paths);
    await setR2WritesFail(true);
    expect(await purge(['lore'])).toEqual([{ rejected: true, name: 'AggregateError' }]);
    expect(await takeEdgeRequests()).toEqual([]);
    await setR2WritesFail(false);
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore'])]);
    expect(await edgeCopies(paths)).toEqual({});
    expect(await servedAs(paths)).toEqual(new Set(['404 MISS']));
  });

  it('stops holding covered responses back once one R2 tombstone has failed three times', async () => {
    const paths = pagePaths('lore', 101);
    const [failing, ...others] = paths;
    await put('lore', paths);
    await servedAs(paths);
    await probe('/r2-writes', { fail: false, failingPaths: [failing] });
    const failedPurge = [{ rejected: true, name: 'AggregateError' }];
    expect(await purge(['lore'])).toEqual(failedPurge);
    expect(await purge(['lore'])).toEqual(failedPurge);
    expect(await takeEdgeRequests()).toEqual([]);
    // The third failure releases the others to one edge tag each.
    expect(await purge(['lore'])).toEqual(failedPurge);
    const released = await takeEdgeRequests();
    expect(sentTags(released)).toHaveLength(100);
    expect(sentTags(released)).not.toContain('lore');
    expect(await edgeCopies(others)).toEqual({});
    // The failing response's copy waits for its own tombstone.
    expect(Object.keys(await edgeCopies([failing!]))).toEqual([failing]);
    await setR2WritesFail(false);
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    expect(sentTags(await takeEdgeRequests())).toHaveLength(1);
    expect(await edgeCopies(paths)).toEqual({});
  });

  it('carries tags past four requests over to the next page', async () => {
    const tags = Array.from({ length: 401 }, (_, index) => `pair-${index}`);
    const responses = tags.flatMap((tag) => [{ path: `/${tag}/a`, tag }, { path: `/${tag}/b`, tag }]);
    const paths = responses.map(({ path }) => path);
    await putEach(responses);
    await servedAs(paths);
    expect(await purge(tags)).toEqual([acknowledged(true)]);
    const requests = await takeEdgeRequests();
    // Each tag is sent once; a page sends four requests and the next one carries on.
    expect(requests.map(({ tags: sent }) => sent.length)).toEqual([100, 100, 100, 100, 1]);
    expect(new Set(sentTags(requests))).toEqual(new Set(tags));
    expect(await edgeCopies(paths)).toEqual({});
  });

  it('sends its own edge tag for a response queued again while a tag purge is in flight', async () => {
    const paths = pagePaths('lore', 101);
    await put('lore', paths);
    await servedAs(paths);
    const outcomes = z.array(outcomeSchema).parse(await probe('/purge-requeued-in-flight', { tags: ['lore'], path: paths[0], tag: 'lore' }));
    expect(outcomes).toEqual([acknowledged(true), acknowledged(true)]);
    const [covered, ...perResponse] = await takeEdgeRequests();
    expect(covered).toEqual(tagPurge(['lore']));
    expect(sentTags(perResponse)).toHaveLength(1);
    // The copy filled from the refilled revision after the tag purge went out is purged by its own tag.
    expect(await edgeCopies(paths)).toEqual({});
  });

  it('sends a batched tag purge from the scheduled flush as one request', async () => {
    const paths = pagePaths('lore', 101);
    await put('lore', paths);
    await servedAs(paths);
    expect(await batchedPurge(LORE_TAG)).toEqual(acknowledged(true));
    expect(await takeEdgeRequests()).toEqual([]);
    const shard = await metadataShard();
    expect(await shard.retryPendingTombstones()).toBe(false);
    expect(await takeEdgeRequests()).toEqual([tagPurge(['lore'])]);
    expect(await edgeCopies(paths)).toEqual({});
  });

  it('gives a response stored again after a refused tag purge its own edge tag on the retry', async () => {
    const paths = pagePaths('lore', 3);
    await put('lore', paths);
    await setEdge('refuse');
    expect(await purge(['lore'])).toEqual([acknowledged(false)]);
    await takeEdgeRequests();
    await put('lore', paths.slice(0, 1), 'refilled');
    await servedAs(paths.slice(0, 1));
    await setEdge('accept');
    expect(await purge(['lore'])).toEqual([acknowledged(true)]);
    const [covered, ...perResponse] = await takeEdgeRequests();
    expect(covered).toEqual(tagPurge(['lore']));
    expect(sentTags(perResponse)).toHaveLength(1);
    expect(await edgeCopies(paths)).toEqual({});
    expect(await servedAs(paths)).toEqual(new Set(['404 MISS']));
  });
});

// The patch keeps its schema out of upstream's numbered migrations. An object that another build
// migrated could mean anything to this one, so it must refuse to start (#123).
describe('Workers Response Store patch migrations', () => {
  // Each case restarts its runtime, which resets the module state of every namespace, so it starts its own.
  beforeEach(async () => {
    runtime = new Miniflare(runtimeOptions());
    await runtime.ready;
  });

  afterEach(async () => {
    await runtime.dispose();
  });

  it.each([
    { name: 'a newer upstream migration', migration: { upstream: 11 }, message: /newer than the DaoYuan patch's base 10/ },
    { name: 'an unknown patch migration', migration: { patch: 'edge-tag-purge-2' }, message: /does not know: edge-tag-purge-2/ },
  ])('refuses to start an object that records $name', async ({ migration, message }) => {
    await put('lore', ['/r']);
    await (await metadataShard()).recordForeignMigration(migration);
    await runtime.setOptions(runtimeOptions());
    // The proxied stub can reject while the call is being made, so the whole call is awaited here.
    await expect(async () => (await metadataShard()).retryPendingTombstones()).rejects.toThrow(message);
  });

  it('upgrades an object holding upstream 1.2.1 entries and queued tombstones', async () => {
    const old = pagePaths('old', 2);
    const queued = pagePaths('queued', 2);
    await put('old', old);
    await put('queued', queued);
    await setEdge('refuse');
    expect(await purge(['queued'])).toEqual([acknowledged(false)]);
    for (const path of old) await probe('/forget-r2-edge-tags', { path });
    await (await metadataShard()).revertToUpstreamSchema();
    // The restart also resets the module: the edge model and its faults start empty.
    await runtime.setOptions(runtimeOptions());
    await servedAs(old);
    expect(Object.values(await edgeCopies(old))).toEqual(old.map(() => [expect.any(String)]));
    // Upstream's revisions and queued rows keep one edge tag each.
    expect(await purge(['old'])).toEqual([acknowledged(true)]);
    const settled = sentTags(await takeEdgeRequests());
    expect(settled).toHaveLength(4);
    expect(settled).not.toContain('old');
    expect(settled).not.toContain('queued');
    expect(await edgeCopies(old)).toEqual({});
    // Revisions published after the upgrade are covered.
    const fresh = pagePaths('fresh', 2);
    await put('fresh', fresh);
    await servedAs(fresh);
    expect(await purge(['fresh'])).toEqual([acknowledged(true)]);
    expect(await takeEdgeRequests()).toEqual([{ operation: 'purge', tags: ['fresh'], accepted: true }]);
    expect(await edgeCopies(fresh)).toEqual({});
  });
});
