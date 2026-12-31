// @vitest-environment node

import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import createResponseStoreCdnCacheAdapter from '@vinext/cloudflare/cache/response-store-cdn.runtime';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { getCdnCacheAdapter, setCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import { afterEach, expect, it, vi } from 'vitest';
import { runCdnRoute } from '#test/vinext-cdn-admission';
import { installResponseStorePurge } from '#test/response-store';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { decodeRegistryIndexWire, identifyRegistryIndex } from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import {
  identifyReleaseDocument,
  releaseDocumentWireSchemaV1,
} from '@daoyuan/domain/registry/release-document';
import {
  registryMetadataQueueMessageCodec,
} from '@daoyuan/registry/domain/metadata-queue-message';
import { createMaterializedRegistryPublicReader } from '@daoyuan/registry/server/materialized/public-reader';
import type { MaterializedRegistrySnapshot } from '@daoyuan/registry/server/materialized/registry-reader';
import { revalidateWorkshopConsumerCache } from '@/platform/registry/consumer-cache';
import type { RegistryConsumerCacheInvalidation } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import { createWorkshopAccessProxy } from '@/platform/access/proxy';
import { routeWorkshopRegistryMetadataQueueBatch } from '@/platform/providers/cloudflare/registry-metadata-consumer';
import { refreshWorkshopConsumerPages } from '@/platform/providers/cloudflare/maintenance-request';
import { createWorkshopConsumerCacheRefreshHandler } from '@/app/workshop/api/internal/maintenance/consumer-cache/_lib/handler';
import { cacheabilityRequestIdentity } from '../../../../../../node_modules/vinext/dist/server/cacheability-manifest.js';
import { createWorkshopRegistryHttpHandlers } from './handlers';

vi.mock('next/cache', () => import('vinext/shims/cache'));
vi.mock('#workshop/provider/cache-headers', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-headers.ts')).href,
));
vi.mock('#workshop/provider/cache-invalidation', () => vi.importActual<Record<string, unknown>>(
  pathToFileURL(resolve(process.cwd(), 'src/platform/providers/cloudflare/cache-invalidation.ts')).href,
));
const { config } = await vi.importActual<{ config: { matcher: readonly string[] } }>(
  pathToFileURL(resolve(process.cwd(), 'src/proxy.ts')).href,
);
const previousAdapter = getCdnCacheAdapter();
afterEach(() => { setCdnCacheAdapter(previousAdapter); vi.unstubAllEnvs(); });

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const alphaId = `mod:${publisherId}.alpha`;
const betaId = `mod:${publisherId}.beta`;
const baseUrl = 'https://registry-objects.example/';
const secret = 'cHJldmlldy1jb25zdW1lci1jYWNoZS1yZWZyZXNoLXNlY3JldA';
const environment = {
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: secret,
};

async function publishedRelease(slug: string, version: string) {
  const title = slug === 'alpha' ? 'Alpha' : 'Beta';
  const entryId = 'entry_018f0000-0000-7000-8000-000000000001';
  const document = releaseDocumentWireSchemaV1.parse({
    schemaVersion: 1,
    package: { type: 'mod', id: `mod:${publisherId}.${slug}`, name: `${publisherId}.${slug}`, version, displayName: title, publisherId },
    summary: `${title} ${version}`, tags: ['story'],
    artifact: { sha256: 'c'.repeat(64), byteLength: 2048, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' }, conflicts: {},
    entries: { [entryId]: { type: 'regex', defaultEnabled: true, content: {
      id: '00000000-0000-4000-8000-000000000001', scriptName: title, disabled: false, runOnEdit: false,
      findRegex: title, trimStrings: [], replaceString: title, placement: [1], substituteRegex: 0,
      minDepth: null, maxDepth: null, markdownOnly: false, promptOnly: false,
    } } },
    ordering: { worldbookOrder: [], regexOrder: [entryId], styleOrder: [] },
    readme: `# ${title} ${version}`, styles: {}, assets: {},
  });
  const identity = await identifyReleaseDocument(document);
  const pathname = `packages/${slug === 'alpha' ? '018f0000-0000-7000-8000-000000000001' : '018f0000-0000-7000-8000-000000000002'}/releases/${version}/release-document.json`;
  return {
    identity, pathname,
    release: {
      version, availability: 'available' as 'available' | 'yanked', displayName: title, summary: document.summary,
      tags: document.tags, publishedAt: version === '2.0.0' ? '2026-09-08T00:00:00.000Z' : '2026-09-07T00:00:00.000Z',
      counts: { dependencies: 1, conflicts: 0, worldbookEntries: 0, characterEntries: 0, regexEntries: 1, styles: 0, assets: 0 },
      dependencies: document.dependencies, conflicts: {}, artifact: document.artifact, thumbnail: null,
      releaseDocument: { pathname, sha256: identity.sha256, byteLength: identity.byteLength, mediaType: 'application/json' },
    },
  };
}

it('updates real published projections through content events and retains them for renewal-only events', async () => {
  setCdnCacheAdapter(createResponseStoreCdnCacheAdapter({}));
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
  const [alpha1, alpha2, beta] = await Promise.all([
    publishedRelease('alpha', '1.0.0'), publishedRelease('alpha', '2.0.0'), publishedRelease('beta', '1.0.0'),
  ]);
  // Only the external snapshot/object store and edge storage/purge are substituted.
  const objects = new Map([alpha1, alpha2, beta].map((item) => [`${baseUrl}${item.pathname}`, item.identity.bytes]));
  let generation = 0;
  async function snapshot({ published = false, yanked = false, withdrawn = false, name = 'Original publisher' } = {}): Promise<MaterializedRegistrySnapshot> {
    const publisher = { publisherId, currentDisplayName: name, currentAvatarUrl: null };
    const releases = published ? [{ ...alpha2.release, availability: yanked ? 'yanked' : 'available' }, alpha1.release] : [alpha1.release];
    const alpha = withdrawn
      ? { packageId: alphaId, availability: 'withdrawn', releases: releases.map((release) => ({ version: release.version, artifact: { sha256: release.artifact.sha256 }, dependencies: release.dependencies, conflicts: release.conflicts })) }
      : { packageId: alphaId, type: 'mod', availability: 'available', publisher, releases };
    const rawIndex = { schemaVersion: 1, cardManifests: [await loadPublishedCardManifest('5.2.0')], packages: [alpha, ...(published ? [{ packageId: betaId, type: 'mod', availability: 'available', publisher, releases: [beta.release] }] : [])] };
    const identity = await identifyRegistryIndex(rawIndex);
    const createdAt = Date.now() - 1000;
    return {
      index: decodeRegistryIndexWire(rawIndex),
      descriptor: registrySnapshotDescriptorWireSchemaV1.parse({
        schemaVersion: 1, trustDomain: 'preview', generation: String(++generation),
        createdAt: new Date(createdAt).toISOString(), expiresAt: new Date(createdAt + 604800000).toISOString(),
        contentBaseUrl: baseUrl, indexPath: `workshop-static/registry/v1/indexes/${identity.sha256}.json`,
        indexSha256: identity.sha256, indexByteLength: identity.byteLength,
        signature: { algorithm: 'Ed25519', keyId: 'preview-registry-v1', value: 'A'.repeat(86) },
      }),
    };
  }
  let stored = await snapshot();
  let snapshotReads = 0;
  const reader = createMaterializedRegistryPublicReader({
    loadSnapshot: async () => { snapshotReads++; return stored; },
    fetchReleaseDocumentBytes: async (url) => {
      const bytes = objects.get(url); if (!bytes) throw new Error('missing object'); return bytes;
    },
    releaseDocuments: { reuse: (_snapshot, _release, verify) => verify },
  });
  const handlers = createWorkshopRegistryHttpHandlers({ environment, getRequestService: () => reader });
  const edge = new Map<string, Response>();
  const context = { waitUntil() {} };
  installResponseStorePurge(async ({ tags = [] }) => {
    for (const [key, response] of edge) {
      if (response.headers.get('cache-tag')?.split(',').some(tag => tags.includes(tag))) edge.delete(key);
    }
    return { backingStoreUpdated: true, edgePurgeAccepted: true };
  });
  const middleware = { config, proxy: createWorkshopAccessProxy({ environment, readAccess: async () => ({ kind: 'unauthenticated' }) }) };
  async function get(path: string, handler: (request: Request) => Promise<Response>): Promise<Response> {
    const request = new Request(`https://workshop.example${path}`, { headers: { Accept: 'application/json' } });
    const identity = cacheabilityRequestIdentity(request);
    if (!identity) throw new Error('request is not cacheable');
    const key = `${new URL(request.url).origin}${identity.requestKey}`;
    const hit = edge.get(key); if (hit) return hit.clone();
    const response = await runCdnRoute(request, { middleware, handler, dynamic: 'auto', context });
    if (response.status === 200) {
      expect(response.headers.get('cache-tag')?.split(',')).toContain(encodeCloudflareCacheTag('workshop-registry-public:v1:preview'));
      edge.set(key, response.clone());
    }
    return response;
  }
  let plan: RegistryConsumerCacheInvalidation | undefined;
  const maintenance = createWorkshopConsumerCacheRefreshHandler({ environment, refreshConsumerPages: () => revalidateWorkshopConsumerCache(plan) });
  const refresh = () => refreshWorkshopConsumerPages((request) => runCdnRoute(request, { middleware, handler: maintenance, dynamic: 'force-dynamic', context }), environment);
  async function event(kind: 'content' | 'unchanged' | 'renewal') {
    let acked = false;
    const requestId = '019b1022-8a8e-7a86-96e8-3d458ac39d01';
    const execution = {
      action: kind === 'renewal'
        ? { kind: 'snapshot_renewal' as const, requestId, generation: stored.descriptor.generation, recovery: 'committed' as const }
        : { kind: 'none' as const, reason: 'descriptor_fresh' as const },
    };
    await routeWorkshopRegistryMetadataQueueBatch({ queue: 'daoyuan-workshop-preview-registry-metadata', messages: [{
      id: 'queue-message-1',
      body: registryMetadataQueueMessageCodec.encode(kind === 'content' ? { kind: 'request_committed', requestId } : { kind: 'scheduled_reconciliation' }),
      attempts: 1, ack() { acked = true; }, retry() { throw new Error('unexpected retry'); },
    }] }, environment, {
      getWriter: () => ({
        recoverReadySnapshot: async () => ({ status: 'unchanged' }),
        publishRequest: async (refreshRequestId) => ({ status: 'unchanged', refreshRequestId }),
        readPendingRequestIds: async () => [],
      }),
      getMaintenanceService: () => ({ runScheduledMaintenance: async () => execution, runCardManifestReconciliation: async () => execution }),
      refreshConsumerPages: refresh, sendQueueMessage: async () => { throw new Error('unexpected redrive'); },
      startWikiWork: async () => undefined,
    });
    expect(acked).toBe(true);
  }
  const alphaQuery = '/workshop/api/registry/packages?query=Alpha';
  const betaQuery = '/workshop/api/registry/packages?query=Beta';
  const alphaPath = `/workshop/api/registry/packages/${encodeURIComponent(alphaId)}`;
  const exactPath = `${alphaPath}/releases/2.0.0`;
  const browse = (view: string) => get(`${exactPath}/browse?kind=${view}`, request =>
    handlers.getReleaseBrowse(request, Promise.resolve({ packageId: alphaId, version: '2.0.0' })));
  const search = () => browse('search&offset=0');
  const publisherPath = `/workshop/api/registry/publishers/${publisherId}`;
  const latest = (request: Request) => handlers.getLatestPackage(request, Promise.resolve({ packageId: alphaId }));
  const exact = (request: Request) => handlers.getExactRelease(request, Promise.resolve({ packageId: alphaId, version: '2.0.0' }));
  const history = (request: Request) => handlers.getReleaseHistory(request, Promise.resolve({ packageId: alphaId }));
  const publisher = (request: Request) => handlers.getPublisher(request, Promise.resolve({ publisherId }));
  expect(await (await get(alphaQuery, handlers.listPackages)).json()).toMatchObject({ data: { items: [{ packageId: alphaId, latestRelease: { version: '1.0.0' } }] } });
  expect(await (await get(betaQuery, handlers.listPackages)).json()).toMatchObject({ data: { items: [] } });
  const historyPath = `${alphaPath}/releases`;
  const oldReleasePath = `${alphaPath}/releases/1.0.0`;
  const oldRelease = (request: Request) => handlers.getExactRelease(request, Promise.resolve({ packageId: alphaId, version: '1.0.0' }));
  expect((await browse('overview')).status).toBe(404);
  const control = await (await get(oldReleasePath, oldRelease)).text();
  await (await get(historyPath, history)).text();
  const beforeRepeat = snapshotReads;
  await get(alphaQuery, handlers.listPackages); await get(betaQuery, handlers.listPackages);
  expect(snapshotReads).toBe(beforeRepeat);
  // Publication changes the real search projection; both existing query variants must leave the edge.
  plan = { kind: 'scoped', pagePaths: [], apiScopes: [
    { kind: 'directory' },
    { kind: 'package-history', packageId: alphaId },
  ] };
  stored = await snapshot({ published: true }); await event('content');
  plan = undefined;
  expect(await (await get(alphaQuery, handlers.listPackages)).json()).toMatchObject({ data: { items: [{ latestRelease: { version: '2.0.0' } }] } });
  expect(await (await get(betaQuery, handlers.listPackages)).json()).toMatchObject({ data: { items: [{ packageId: betaId }] } });
  const historyRead = await get(historyPath, history);
  expect(await historyRead.json()).toMatchObject({ data: { releases: [{ version: '2.0.0' }, { version: '1.0.0' }] } });
  const beforeControl = snapshotReads;
  expect(await (await get(oldReleasePath, oldRelease)).text()).toBe(control);
  expect(snapshotReads).toBe(beforeControl);
  expect(await (await get(exactPath, exact)).json()).toMatchObject({ data: { availability: 'available' } });
  const raw = () => get(`${exactPath}/readme/raw`, (request) => handlers.getReleaseReadmeRaw(request, Promise.resolve({ packageId: alphaId, version: '2.0.0' })));
  expect(await (await raw()).text()).toBe('# Alpha 2.0.0');
  expect(await (await get('/workshop/api/registry/targets?query=Beta', handlers.listTargets)).json()).toMatchObject({ data: { targets: [{ targetId: betaId }] } });
  expect(await (await search()).json()).toMatchObject({ data: { view: { projection: { texts: ['alpha'] } } } });
  expect(await (await browse('overview')).json()).toMatchObject({ data: { availability: 'available' } });
  plan = { kind: 'scoped', pagePaths: [], apiScopes: [
    { kind: 'package-summary', packageId: alphaId },
    { kind: 'release-availability', packageId: alphaId, version: '2.0.0' },
  ] };
  stored = await snapshot({ published: true, yanked: true }); await event('content');
  expect((await search()).status).toBe(404);
  expect(await (await browse('overview')).json()).toMatchObject({ data: { availability: 'yanked' } });
  expect(await (await get(alphaPath, latest)).json()).toMatchObject({ data: { latestRelease: { version: '1.0.0' } } });
  expect(await (await get(exactPath, exact)).json()).toMatchObject({ data: { availability: 'yanked', artifact: { downloadUrl: null } } });
  stored = await snapshot({ published: true }); await event('content');
  plan = undefined;
  expect((await search()).status).toBe(200);
  expect(await (await get(alphaPath, latest)).json()).toMatchObject({ data: { latestRelease: { version: '2.0.0' } } });
  expect(await (await get(publisherPath, publisher)).json()).toMatchObject({ data: { currentDisplayName: 'Original publisher' } });
  stored = await snapshot({ published: true, name: 'Renamed publisher' }); await event('content');
  expect(await (await get(publisherPath, publisher)).json()).toMatchObject({ data: { currentDisplayName: 'Renamed publisher' } });
  stored = await snapshot({ published: true, withdrawn: true }); await event('content');
  expect((await browse('overview')).status).toBe(404);
  const hidden = await get(exactPath, exact); expect(hidden.status).toBe(404); expect(hidden.headers.get('cache-control')).toContain('no-store');
  expect(await (await get(alphaQuery, handlers.listPackages)).json()).toMatchObject({ data: { items: [] } });
  stored = await snapshot({ published: true }); await event('content');
  expect((await get(exactPath, exact)).status).toBe(200);
  expect((await browse('overview')).status).toBe(200);
  await get(alphaQuery, handlers.listPackages);
  const beforeUnchanged = snapshotReads;
  await event('unchanged');
  stored = await snapshot({ published: true });
  await event('renewal');
  await get(alphaQuery, handlers.listPackages); await get(exactPath, exact); await browse('overview');
  expect(snapshotReads).toBe(beforeUnchanged);
});
