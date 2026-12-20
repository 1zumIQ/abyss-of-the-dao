import { strict as assert } from 'node:assert';
import { generateKeyPairSync, sign } from 'node:crypto';
import { availableParallelism } from 'node:os';

import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  decodeRegistryIndexWire,
  identifyRegistryIndex,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  encodeRegistryCanonicalJson,
  encodeRegistryIndexWire,
} from '@daoyuan/domain/registry/snapshot';
import { downloadRankingSnapshotCodec, type DownloadRankingSnapshotDataV2 } from '@daoyuan/registry/domain';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import { registryIndexPathnameV1, REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS, registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import { createArtifactDownloadService } from '@daoyuan/registry/server/artifact-download-service';
import { buildOpeningDirectory } from '@daoyuan/domain/opening/directory-projection';
import { createDownloadRankingService } from '@daoyuan/registry/server/download-rankings';
import { createMaterializedArtifactAdmissionLoader } from '@daoyuan/registry/server/materialized/artifact';
import { createMaterializedRegistryReader } from '@daoyuan/registry/server/materialized/registry-reader';
import type { PrivateArtifactFactV1 } from '@daoyuan/registry/server/artifact-download-runtime';
import { createWorkshopPrivateArtifactSigner } from '#workshop/provider/artifact-signer';
import { createWorkshopDownloadRankingRuntimeCache } from '#workshop/provider/download-ranking-runtime';

// Local synthetic inputs only. No fetch, Redis, database, account credentials,
// production writes, or remote load. CPU is process user+system, not wall time
// and not a Cloudflare billing measurement. Run one benchmark process at a time.
const SAMPLE_COUNT = 9;
const WARMUP_COUNT = 3;
const profileArguments = process.argv.slice(2);
assert.ok(profileArguments.every((argument) => argument === '--artifact-only'));
const artifactOnly = profileArguments.includes('--artifact-only');
const startedAt = new Date().toISOString();
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const contentBaseUrl = 'https://registry-cpu-profile.invalid/';
const keyId = 'registry-cpu-profile-v1';
const version = '2.0.0';

type Sample = Readonly<{ cpuMs: number; wallMs: number; rssBytes: number }>;
type Result = Readonly<{
  phase: string;
  iterationsPerSample: number;
  cpuP50Ms: number;
  cpuP95Ms: number;
  wallP50Ms: number;
  rssP50Bytes: number;
  rssPeakBytes: number;
  samples: readonly Sample[];
}>;

async function profile(
  phase: string,
  action: () => unknown | Promise<unknown>,
  iterationsPerSample = 1,
): Promise<Result | undefined> {
  if (artifactOnly && !phase.startsWith('artifact-')) return undefined;
  if (artifactOnly) iterationsPerSample = 500;
  for (let index = 0; index < WARMUP_COUNT; index += 1) {
    for (let warmup = 0; warmup < (artifactOnly ? iterationsPerSample : 1); warmup += 1) {
      await action();
    }
  }
  const samples: Sample[] = [];
  for (let sample = 0; sample < SAMPLE_COUNT; sample += 1) {
    const cpuStart = process.cpuUsage();
    const wallStart = performance.now();
    for (let index = 0; index < iterationsPerSample; index += 1) await action();
    const cpu = process.cpuUsage(cpuStart);
    samples.push({
      cpuMs: (cpu.user + cpu.system) / 1_000 / iterationsPerSample,
      wallMs: (performance.now() - wallStart) / iterationsPerSample,
      rssBytes: process.memoryUsage().rss,
    });
  }
  const percentile = (field: keyof Sample, ratio: number) => {
    const sorted = samples.map((sample) => sample[field]).sort((a, b) => a - b);
    return sorted[Math.ceil(sorted.length * ratio) - 1]!;
  };
  const result = {
    phase,
    iterationsPerSample,
    cpuP50Ms: percentile('cpuMs', 0.5),
    cpuP95Ms: percentile('cpuMs', 0.95),
    wallP50Ms: percentile('wallMs', 0.5),
    rssP50Bytes: percentile('rssBytes', 0.5),
    rssPeakBytes: Math.max(...samples.map((sample) => sample.rssBytes)),
    samples,
  };
  process.stderr.write(`${phase}: CPU P50 ${result.cpuP50Ms.toFixed(3)} ms\n`);
  return result;
}

async function fixture(packageCount: number) {
  const packages = Array.from({ length: packageCount }, (_, index) => {
    const recordId = `018f0000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`;
    return {
      packageId: `mod:${publisherId}.cpu_${String(index).padStart(4, '0')}`,
      type: 'mod',
      availability: 'available',
      publisher: {
        publisherId,
        currentDisplayName: 'Synthetic CPU fixture',
        currentAvatarUrl: null,
      },
      releases: [version, '1.0.0'].map((releaseVersion) => ({
        version: releaseVersion,
        availability: 'available',
        displayName: 'Synthetic release',
        summary: 'No production data',
        tags: ['story'],
        publishedAt: '2026-07-20T00:00:00.000Z',
        counts: {
          dependencies: 1, conflicts: 0, worldbookEntries: 1,
          characterEntries: 0, regexEntries: 0, styles: 0, assets: 0,
        },
        dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
        conflicts: {},
        artifact: { sha256: 'a'.repeat(64), byteLength: 2_048, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
        releaseDocument: {
          pathname: `packages/${recordId}/releases/${releaseVersion}/release-document.json`,
          sha256: 'b'.repeat(64), byteLength: 1_024, mediaType: 'application/json',
        },
        thumbnail: null,
      })),
    };
  });
  // Normalize a shipped V1 fixture, then measure the current V3 wire.
  const normalized = decodeRegistryIndexWire({ schemaVersion: 1, cardManifests: [], packages });
  const emptyDirectory = await identifyOpeningDirectory(buildOpeningDirectory([]));
  const index = { ...normalized, openingDirectory: openingDirectoryLocator(emptyDirectory) };
  const identity = await identifyRegistryIndex(encodeRegistryIndexWire(index));
  const indexBytes = identity.bytes;
  const keyPair = generateKeyPairSync('ed25519');
  const rawPublicKey = new Uint8Array(keyPair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
  const createdAtMs = Date.now() - 60_000;
  const unsigned = {
    schemaVersion: 1, trustDomain: 'preview', generation: '1',
    createdAt: new Date(createdAtMs).toISOString(),
    expiresAt: new Date(createdAtMs + REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS).toISOString(),
    contentBaseUrl,
    indexPath: registryIndexPathnameV1(identity.sha256),
    indexSha256: identity.sha256, indexByteLength: identity.byteLength,
    signature: { algorithm: 'Ed25519', keyId, value: 'A'.repeat(86) },
  } as const;
  const signature = sign(null, createRegistrySnapshotProtectedSignatureBytesV1(unsigned).bytes, keyPair.privateKey);
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse({
    ...unsigned,
    signature: { ...unsigned.signature, value: signature.toString('base64url') },
  });
  const descriptorBytes = encodeRegistryCanonicalJson(registrySnapshotDescriptorWireSchemaV1, descriptor).bytes;
  const metrics = { currentReads: 0, indexReads: 0 };
  const createReader = () => createMaterializedRegistryReader({
    readCurrentPointer: async () => { metrics.currentReads += 1; return descriptorBytes; },
    fetchImmutableBytes: async () => { metrics.indexReads += 1; return indexBytes; },
    builtInTrustRoot: { trustDomain: 'preview', contentBaseUrl, keys: [{ keyId, rawPublicKey }] },
  });
  return { index, indexBytes, indexText: identity.canonicalJson, descriptor, descriptorBytes, rawPublicKey, createReader, metrics };
}

async function run(packageCount: number) {
  const input = await fixture(packageCount);
  const reader = input.createReader();
  const snapshot = await reader();
  const selection = input.index.packages.slice(0, 60).map((pkg) => pkg.packageId).sort();
  const counts = new Map(input.index.packages.map((pkg) => [pkg.packageId, 10]));
  const asOf = new Date().toISOString();
  const rankingSnapshot: DownloadRankingSnapshotDataV2 = {
    asOf,
    registryIdentity: input.descriptor.indexSha256,
    rankedPackageIds: [...counts.keys()].sort(),
    visiblePackageCounts: Object.fromEntries(counts),
  };
  const cachedText = JSON.stringify(downloadRankingSnapshotCodec.encode(rankingSnapshot));
  const cacheCalls = { get: 0, set: 0 };
  const runtimeCache = createWorkshopDownloadRankingRuntimeCache();
  const previousCaches = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: { default: {
      match: async () => { cacheCalls.get += 1; return new Response(cachedText); },
      put: async () => { cacheCalls.set += 1; },
    } },
  });
  const authority = {
    record: async () => undefined,
    readSnapshot: async () => ({ asOf, counts }),
  };
  // A new service is a new isolate: it has no snapshot of its own yet.
  const createHit = () => createDownloadRankingService({
    environment: 'preview', readCurrent: reader.readCurrent, counts: authority,
    cache: runtimeCache, background: { schedule: () => undefined },
    now: () => Date.parse(asOf),
  });
  const hit = createHit();
  const jobs: Array<() => Promise<void>> = [];
  const createMiss = () => createDownloadRankingService({
    environment: 'preview', readCurrent: reader.readCurrent, counts: authority,
    cache: { get: async () => null, set: runtimeCache.set },
    background: { schedule: (task) => { jobs.push(task); } },
    now: () => Date.parse(asOf),
  });
  const admission = createMaterializedArtifactAdmissionLoader({ loadSnapshot: reader });
  const packageId = selection[0]!;
  const signer = createWorkshopPrivateArtifactSigner({
    DAOYUAN_ENVIRONMENT: 'preview',
    DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://cpu-profile.invalid',
    DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: 'a'.repeat(32),
    DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID: 'synthetic-not-a-real-access-key',
    DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY: 'synthetic-not-a-real-secret',
  });
  const fixtureArtifact = snapshot.index.packages[0]!.releases[0]!.artifact;
  assert.ok('byteLength' in fixtureArtifact && 'mediaType' in fixtureArtifact);
  const fact: PrivateArtifactFactV1 = {
    packageRecordId: '018f0000-0000-7000-8000-000000000001', packageId, version,
    environment: 'preview', storeIdentity: 'workshop-preview-blob-private',
    pathname: `packages/018f0000-0000-7000-8000-000000000001/releases/${version}/artifact.dymod`,
    etag: 'synthetic-etag', artifact: fixtureArtifact,
    signingKeyId: 'synthetic-artifact-key',
  };
  const service = createArtifactDownloadService({
    loadAdmission: admission, loadPrivateFact: async () => fact, signer, counts: authority,
  });
  const results: Array<Result | undefined> = [];
  try {
    results.push(await profile('descriptor-canonical-decode', () => decodeRegistrySnapshotDescriptorCanonicalBytesV1(input.descriptorBytes), 25));
    results.push(await profile('descriptor-signature-verification', () => verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(input.descriptor, { trustDomain: 'preview', keyId, rawPublicKey: input.rawPublicKey }), 25));
    results.push(await profile('index-json-parse', () => JSON.parse(input.indexText) as unknown, 5));
    results.push(await profile('index-canonical-json', () => requireCanonicalJson(input.index), 1));
    const indexWire: unknown = JSON.parse(input.indexText);
    results.push(await profile('index-strict-schema-decode', () => decodeRegistryIndexWire(indexWire), 5));
    results.push(await profile('index-full-integrity-verification', () => verifyRegistryIndexBytesAgainstDescriptorV1(input.descriptor, input.indexBytes), 1));
    results.push(await profile('reader-cold', () => input.createReader()(), 1));
    results.push(await profile('reader-warm-current-recheck', () => reader(), 25));
    results.push(await profile('ranking-json-parse', () => JSON.parse(cachedText) as unknown, 10));
    const rankingWire: unknown = JSON.parse(cachedText);
    results.push(await profile('ranking-json-schema-walk', () => z.json().parse(rankingWire), 10));
    results.push(await profile('ranking-envelope-decode', () => downloadRankingSnapshotCodec.decode(rankingWire), 10));
    results.push(await profile('counts-cache-hit', () => createHit().readPackages(selection), 10));
    results.push(await profile('counts-isolate-hit', () => hit.readPackages(selection), 10));
    results.push(await profile('counts-cache-miss-and-fill', async () => {
      await createMiss().readPackages(selection);
      while (jobs.length) await jobs.shift()!();
    }, 10));
    results.push(await profile('artifact-admission-warm', () => admission({ packageId, version }), 25));
    results.push(await profile('artifact-r2-signing-only', () => signer({ pathname: fact.pathname, issuedAtMs: Date.now() }), 25));
    results.push(await profile('artifact-issue-warm', () => service.issue({ packageId, version, consumerIdentifier: 'synthetic-consumer' }), 25));
    const checkedCounts = await hit.readPackages(selection);
    assert.equal(checkedCounts.data.items.length, 60);
    assert.equal(checkedCounts.data.items[0]!.downloadCount, 10);
    const capability = await service.issue({ packageId, version, consumerIdentifier: 'synthetic-consumer' });
    assert.equal(capability.packageId, packageId);
    assert.equal(new URL(capability.download.url).hostname, `${'a'.repeat(32)}.r2.cloudflarestorage.com`);
    return { packageCount, releasesPerPackage: 2, indexBytes: input.indexBytes.byteLength, rankingBytes: Buffer.byteLength(cachedText), metrics: input.metrics, cacheCalls, results: results.filter((result): result is Result => result !== undefined) };
  } finally {
    if (previousCaches) Object.defineProperty(globalThis, 'caches', previousCaches);
    else Reflect.deleteProperty(globalThis, 'caches');
  }
}

const cases = [];
for (const packageCount of [100, 2_000]) cases.push(await run(packageCount));
process.stdout.write(`${JSON.stringify({
  schemaVersion: 1,
  startedAt, finishedAt: new Date().toISOString(),
  provider: 'cloudflare (Node conditional export)',
  cpuScope: 'process.cpuUsage user+system; milliseconds per operation',
  memoryScope: 'Node process RSS sampled after each batch; this is a local Worker-process proxy, not Cloudflare isolate billing memory',
  node: process.env.DAOYUAN_BENCHMARK_NODE ?? 'synthetic',
  fixture: 'synthetic, real schemas/crypto/cache adapter; in-memory pointer/objects/counts/private fact; no remote I/O',
  nodeVersion: process.version, platform: process.platform, arch: process.arch,
  availableParallelism: availableParallelism(), sampleCount: SAMPLE_COUNT, warmupCount: WARMUP_COUNT,
  mode: artifactOnly ? 'artifact-only' : 'full',
  warmupIterationsPerBatch: artifactOnly ? 500 : 1,
  cases,
}, null, 2)}\n`);
