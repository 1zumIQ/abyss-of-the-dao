import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

let miniflare: Miniflare;
let inspector: WebSocket;
const heapSamples: number[] = [];
const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
let nextCommandId = 0;
function command(method: string): Promise<unknown> {
  const id = ++nextCommandId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Inspector command timed out: ${method}`)); }, 20_000);
    pending.set(id, { resolve, reject, timer });
    inspector.send(JSON.stringify({ id, method }));
  });
}

async function sampleRetainedMemory() {
  // The pinned workerd implements snapshot collection, but not collectGarbage.
  // Taking a snapshot collects unreachable allocations before reporting the
  // stage's retained heap and ArrayBuffer backing stores. Snapshot chunks are
  // intentionally discarded; this is a retention bound, not a transient peak.
  await command('HeapProfiler.takeHeapSnapshot');
  const usage = z.object({ usedSize: z.number(), backingStorageSize: z.number() })
    .parse(await command('Runtime.getHeapUsage'));
  heapSamples.push(usage.usedSize + usage.backingStorageSize);
}

beforeAll(async () => {
  const bundled = await build({
    bundle: true, platform: 'browser', format: 'esm', write: false,
    conditions: ['cloudflare', 'react-server', 'workerd'], external: ['node:*', 'cloudflare:*'], logLevel: 'silent',
    plugins: [{ name: 'server-marker', setup(esbuild) {
      esbuild.onResolve({ filter: new RegExp('^server-only$') }, () => ({ path: 'server-only', namespace: 'marker' }));
      esbuild.onLoad({ filter: new RegExp('.*'), namespace: 'marker' }, () => ({ contents: 'export {};', loader: 'js' }));
    } }],
    stdin: {
      resolveDir: fileURLToPath(new URL('../../../testing', import.meta.url)),
      loader: 'js', sourcefile: 'publication-runtime-entry.js',
      contents: `
import { createPublicKey } from 'node:crypto';
import { createLargePublicationRead } from './large-publication-fixture';
import { createReleasePublicationProjector } from '../src/server/publication/release-projection';
import { publishReleaseDocumentObjectV1 } from '../src/server/publication/object-publisher';
import { workshopRegistryPublicationBusinessPort as business } from '@daoyuan/publication/server/registry-publication-business-port';
import { projectPackageRelease } from '@daoyuan/publication/server/release-projector';
import { publicationCanonicalIdentity } from '@daoyuan/publication/server/canonical';
import { publicationBuildCodec } from '@daoyuan/publication/domain';
import { putImmutablePrivatePublicationObject } from '@daoyuan/publication/server/object-storage';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';
import { dymodTestPublicKeyValue, dymodTestSigningKeyId } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { runPromise } from '@daoyuan/effect-kit/run';

const publicKey = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: dymodTestPublicKeyValue } });
const keys = { trustDomain: 'preview', keyIds: [dymodTestSigningKeyId], getPublicKey: id => id === dymodTestSigningKeyId ? publicKey : undefined };

export default { async fetch(request, env) {
  // Keep the stage's live inputs/results reachable for an after-invocation
  // retained-memory sample. No debug state exists in the production modules.
  globalThis.__publicationProbeRetained = undefined;
  const checkpoint = value => { globalThis.__publicationProbeRetained = value; };
  const url = new URL(request.url);
  let locked = false;
  const metadata = (object, pathname, access) => {
    const origin = access === 'public' ? 'https://objects.example' : 'https://private.example';
    return { pathname, url: origin + '/' + pathname,
      ...(access === 'public' ? { downloadUrl: origin + '/' + pathname + '?download=1' } : {}),
      size: object.size, etag: object.etag, uploadedAt: object.uploaded,
      contentType: object.httpMetadata.contentType, contentDisposition: 'inline',
      cacheControl: object.httpMetadata.cacheControl ?? 'private' };
  };
  const store = access => ({ access,
    async get(pathname) {
      if (locked) throw new Error('Artifact I/O entered the database transaction');
      const object = await env.OBJECTS.get(pathname);
      if (!object) return null;
      return { stream: object.body, metadata: metadata(object, pathname, access) };
    },
    async head(pathname) {
      const object = await env.OBJECTS.head(pathname);
      return object === null ? null : metadata(object, pathname, access);
    },
    async put(input) {
      const object = await env.OBJECTS.put(input.pathname, input.body, { httpMetadata: {
        contentType: input.contentType, cacheControl: 'public, max-age=' + input.cacheControlMaxAge } });
      return metadata(object, input.pathname, access);
    }
  });
  if (url.pathname === '/build') {
    const { read, bytes } = await createLargePublicationRead(url.searchParams.get('shape'));
    await env.OBJECTS.delete(read.artifact.pathname);
    const artifact = await runPromise(putImmutablePrivatePublicationObject({
      store: store('private'), body: bytes, cacheControlMaxAge: 31536000,
      identity: { pathname: read.artifact.pathname, sha256: read.artifact.object.sha256,
        byteLength: bytes.byteLength, contentType: read.artifact.destination.contentType },
    }));
    const stored = { build: { ...read.build, data: undefined }, submissionContent: { ...read.submissionContent, data: undefined },
      artifact: { ...read.artifact, destination: { ...read.artifact.destination, etag: artifact.destination.etag } },
      assets: read.assets, relationPackageRecords: read.relationPackageRecords };
    await env.OBJECTS.put('source.json', JSON.stringify(stored));
    checkpoint({ read, bytes, stored });
    return Response.json({ submissionBytes: read.submissionContent.payloadBytes, artifactBytes: bytes.byteLength });
  }
  const stored = await (await env.OBJECTS.get('source.json')).json();
  const read = { ...stored, build: { ...stored.build, data: publicationBuildCodec.decode(stored.build.envelope).data },
    submissionContent: { ...stored.submissionContent, data: submissionContentCodec.decode(stored.submissionContent.envelope).data } };
  if (publicationCanonicalIdentity(read.submissionContent.envelope).sha256 !== read.submissionContent.hash) throw new Error('Source hash changed');
  const plan = read.build.data.buildPlan.data;
  const pkg = read.submissionContent.data.package;
  const publisher = pkg.type === 'dlc' ? null : { publisherId: pkg.publisherId, currentDisplayName: 'Memory fixture', currentAvatarUrl: null };
  const context = {
    runTransaction: async operation => { locked = true; try { return await operation({}); } finally { locked = false; } },
    publicationPersistence: { readFinalization: async () => ({ ok: true, value: read }),
      relockFinalization: async () => ({ ok: true, value: read }),
      lockCurrentEligibility: async () => ({ ok: true, value: { state: 'eligible' } }),
      lockFinalization: async () => ({ ok: true, value: { publishedAt: read.build.data.builtAt } }) },
    registryPersistence: { readReleasePackageProjection: async () => ({
      packageRecordId: plan.sourceLineage.packageRecordId, packageId: pkg.id, type: pkg.type, availability: 'available',
      publisher, releases: [], publisherAuthority: pkg.type === 'dlc' ? { type: 'dlc', publisher: null } : {
        type: 'mod', publisher: { publisherId: pkg.publisherId, publicProjectionRevision: 0, publicProjectionChangedAt: read.build.data.builtAt } }
    }) },
    blobPlatform: { environment: 'preview', privateStore: store('private'), publicStore: store('public') },
    publicationBusiness: business, trustedPublicKeys: keys,
  };
  const fence = { releasePublicationId: plan.sourceLineage.releasePublicationId,
    attemptId: '01890d57-02d8-7cc1-98a1-00000000c004' };
  const projector = createReleasePublicationProjector(context);
  if (url.pathname === '/finalize') {
    const release = projectPackageRelease(read, read.build.data.builtAt);
    checkpoint({ read, release });
    return Response.json({ releaseId: release.releaseId, entries: release.entries.length });
  }
  const projection = await runPromise(projector.projectReleasePublication(fence));
  const source = projection.source;
  const published = await runPromise(publishReleaseDocumentObjectV1({ store: context.blobPlatform.publicStore,
    pathname: source.release.releaseDocument.pathname, verifiedDocument: projection.verifiedDocument,
    indexPackage: source.targetPackage, releaseVersion: source.release.version }));
  const checked = await context.runTransaction(tx => runPromise(projector.recheckReleasePublication(tx, fence, projection.finalization)));
  checkpoint({ read, projection, checked });
  return Response.json({ documentBytes: published.identity.byteLength, hash: published.identity.sha256 });
} };
`,
    },
  });
  const output = bundled.outputFiles[0];
  if (output === undefined) throw new Error('Publication Worker bundle is empty');
  miniflare = new Miniflare(convertV4MiniflareOptions({
    name: 'publication-runtime', modules: true, script: output.text,
    compatibilityDate: '2026-07-29', compatibilityFlags: ['nodejs_compat'],
    r2Buckets: ['OBJECTS'],
    inspectorPort: 0,
  }));
  const url = await miniflare.getInspectorURL();
  url.protocol = 'http:';
  const targets = z.array(z.object({ id: z.string(), webSocketDebuggerUrl: z.string() })).parse(
    await (await fetch(new URL('/json/list', url))).json(),
  );
  const target = targets.find(candidate => candidate.id.includes('publication-runtime'));
  if (target === undefined) throw new Error('Publication Worker inspector is unavailable');
  inspector = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    inspector.addEventListener('open', () => resolve(), { once: true });
    inspector.addEventListener('error', reject, { once: true });
  });
  inspector.addEventListener('message', event => {
    const message = z.object({ id: z.number().optional(), error: z.object({ message: z.string() }).optional(), result: z.unknown().optional() })
      .parse(JSON.parse(String(event.data)));
    if (message.id !== undefined) {
      const request = pending.get(message.id);
      if (request !== undefined) {
        clearTimeout(request.timer);
        if (message.error) request.reject(new Error(message.error.message));
        else request.resolve(message.result);
      }
      pending.delete(message.id);
    }
  });
  await command('HeapProfiler.enable');
});

afterAll(async () => { inspector?.close(); await miniflare?.dispose(); });

describe('publication lifecycle in workerd', () => {
  it.each(['dense', 'prose', 'unsplittable', 'script'])('builds, publishes, rechecks and materializes %s using R2', async (shape) => {
    heapSamples.length = 0;
    const buildResponse = await miniflare.dispatchFetch(`http://publication.test/build?shape=${shape}`);
    expect(buildResponse.status, await buildResponse.clone().text()).toBe(200);
    const built = z.object({ artifactBytes: z.number() }).parse(await buildResponse.json());
    expect(built.artifactBytes).toBeGreaterThan(16_000_000);
    await sampleRetainedMemory();
    const publishResponse = await miniflare.dispatchFetch('http://publication.test/publish');
    expect(publishResponse.status, await publishResponse.clone().text()).toBe(200);
    const published = z.object({ documentBytes: z.number(), hash: z.string().length(64) }).parse(await publishResponse.json());
    expect(published.documentBytes).toBeGreaterThan(16_000_000);
    await sampleRetainedMemory();
    const finalized = await miniflare.dispatchFetch('http://publication.test/finalize');
    expect(finalized.status, await finalized.clone().text()).toBe(200);
    expect(z.object({ entries: z.number() }).parse(await finalized.json()).entries).toBeGreaterThanOrEqual(6);
    await sampleRetainedMemory();
    expect(heapSamples).toHaveLength(3);
    if (process.env.DAOYUAN_MEMORY_PROBE_VERBOSE === 'true') console.info({ shape, retainedBytes: heapSamples });
    expect(Math.max(...heapSamples)).toBeLessThan(128 * 1_024 * 1_024);
  }, 240_000);
});
