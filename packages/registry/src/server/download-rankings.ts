import 'server-only';

import type { RuntimeCache } from '@daoyuan/cache/contracts';
import { runFailurePhase, runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';

import {
  PackageDownloadCountsMaxItems,
  downloadRankingPageDataSchemaV1,
  downloadRankingSnapshotCodec,
  packageDownloadCountDataSchemaV1,
  packageDownloadCountsDataSchemaV1,
  type DownloadRankingPageDataV1,
  type DownloadRankingSnapshotDataV2,
  type PackageDownloadCountDataV1,
  type PackageDownloadCountsDataV1,
} from '@daoyuan/registry/domain';

import type {
  ArtifactDownloadCountAuthority,
} from './artifact-download-metrics';
import type {
  AuthenticatedRegistryCurrent,
  MaterializedRegistryReader,
  MaterializedRegistrySnapshot,
} from './materialized/registry-reader';

const DOWNLOAD_RANKING_PROPAGATION_BUDGET_MS = 15_000 as const;
const DOWNLOAD_RANKING_CACHE_HEADROOM_MS = 4_000 as const;
export const DOWNLOAD_RANKING_MAX_SHARED_AGE_SECONDS = 11 as const;

type DownloadRankingBackgroundScheduler = Readonly<{
  schedule(task: () => Promise<void>): void;
}>;

export type DownloadRankingSnapshotRead = Readonly<{
  snapshot: DownloadRankingSnapshotDataV2;
  sharedMaxAgeSeconds: number;
  authorityAgeSeconds: number;
  cacheTag: string;
}>;

export type DownloadRankingService = Readonly<{
  readPage(input: Readonly<{
    pageNumber: number;
    pageSize: number;
  }>): Promise<Readonly<{
    data: DownloadRankingPageDataV1;
    cache: DownloadRankingSnapshotRead;
  }>>;
  readPackage(packageId: string): Promise<Readonly<{
    data: PackageDownloadCountDataV1;
    cache: DownloadRankingSnapshotRead;
  }>>;
  readPackages(packageIds: readonly string[]): Promise<Readonly<{
    data: PackageDownloadCountsDataV1;
    cache: DownloadRankingSnapshotRead;
  }>>;
}>;

type DownloadRankingSnapshotEnvelope = ReturnType<typeof downloadRankingSnapshotCodec.encode>;

type SnapshotFlight = {
  result: Promise<DownloadRankingSnapshotDataV2>;
  snapshot?: DownloadRankingSnapshotDataV2;
};

function runtimeCacheKey(
  environment: 'preview' | 'production',
  registryIdentity: string,
): string {
  return [
    'workshop',
    'artifact-download-rankings',
    'v1',
    `schema-${downloadRankingSnapshotCodec.schemaVersion}`,
    environment,
    registryIdentity,
  ].join(':');
}

function downloadRankingCacheTag(
  environment: 'preview' | 'production',
): string {
  return `workshop-artifact-download-rankings:v1:${environment}`;
}

function projectSnapshot(
  registry: MaterializedRegistrySnapshot,
  counts: Awaited<ReturnType<ArtifactDownloadCountAuthority['readSnapshot']>>,
): DownloadRankingSnapshotEnvelope {
  const rankedPackageIds: string[] = [];
  const visiblePackageCounts: Record<string, number> = {};
  for (const workshopPackage of registry.index.packages) {
    if (workshopPackage.availability !== 'available') continue;
    const downloadCount = counts.counts.get(workshopPackage.packageId) ?? 0;
    visiblePackageCounts[workshopPackage.packageId] = downloadCount;
    if (workshopPackage.releases.some(({ availability }) => availability === 'available')) {
      rankedPackageIds.push(workshopPackage.packageId);
    }
  }
  rankedPackageIds.sort((left, right) => (
    visiblePackageCounts[right]! - visiblePackageCounts[left]!
    || (left < right ? -1 : left > right ? 1 : 0)
  ));
  return downloadRankingSnapshotCodec.encode({
    asOf: counts.asOf,
    registryIdentity: registry.descriptor.indexSha256,
    rankedPackageIds,
    visiblePackageCounts,
  });
}

function sharedMaxAgeSeconds(authorityMs: number, nowMs: number): number {
  const remainingSharedMs = Math.max(
    0,
    authorityMs + DOWNLOAD_RANKING_PROPAGATION_BUDGET_MS
      - DOWNLOAD_RANKING_CACHE_HEADROOM_MS
      - nowMs,
  );
  return Math.min(
    DOWNLOAD_RANKING_MAX_SHARED_AGE_SECONDS,
    Math.floor(remainingSharedMs / 1_000),
  );
}

function cacheFresh(
  snapshot: DownloadRankingSnapshotDataV2,
  registryIdentity: string,
  nowMs: number,
): boolean {
  const authorityMs = Date.parse(snapshot.asOf);
  // A hit must still be shareable: a zero TTL becomes no-store, which the
  // response-store regenerator rejects as uncacheable.
  return snapshot.registryIdentity === registryIdentity
    && Number.isFinite(authorityMs)
    && authorityMs <= nowMs
    && sharedMaxAgeSeconds(authorityMs, nowMs) > 0;
}

function cacheMetadata(
  snapshot: DownloadRankingSnapshotDataV2,
  environment: 'preview' | 'production',
  nowMs: number,
): DownloadRankingSnapshotRead {
  const authorityMs = Date.parse(snapshot.asOf);
  return Object.freeze({
    snapshot,
    sharedMaxAgeSeconds: sharedMaxAgeSeconds(authorityMs, nowMs),
    authorityAgeSeconds: Math.max(0, Math.floor((nowMs - authorityMs) / 1_000)),
    cacheTag: downloadRankingCacheTag(environment),
  });
}

export function createDownloadRankingService(options: Readonly<{
  environment: 'preview' | 'production';
  loadRegistry: MaterializedRegistryReader;
  readCurrent?: () => Promise<AuthenticatedRegistryCurrent>;
  counts: ArtifactDownloadCountAuthority;
  cache: RuntimeCache;
  background: DownloadRankingBackgroundScheduler;
  now?: () => number;
}>): DownloadRankingService {
  const now = options.now ?? Date.now;
  const flights = new Map<string, SnapshotFlight>();

  function fillSnapshot(key: string, registry: MaterializedRegistrySnapshot): SnapshotFlight {
    let scheduled = false;
    const release = () => {
      if (flights.get(key) === flight) flights.delete(key);
    };
    const flight: SnapshotFlight = {
      result: runFailurePhase('download_counts_snapshot', () => (
        options.counts.readSnapshot()
      )).then((counts) => {
        const envelope = runFailurePhaseSync('download_counts_projection', () => (
          projectSnapshot(registry, counts)
        ));
        flight.snapshot = envelope.data;
        const metadata = cacheMetadata(envelope.data, options.environment, now());
        if (metadata.sharedMaxAgeSeconds > 0) {
          try {
            options.background.schedule(async () => {
              try {
                await options.cache.set(key, envelope, {
                  name: 'workshop-artifact-download-rankings',
                  tags: [metadata.cacheTag],
                  ttl: metadata.sharedMaxAgeSeconds,
                });
              } catch {
                // A failed cache write never changes a successful authority read.
              } finally {
                release();
              }
            });
            scheduled = true;
          } catch {
            // Scheduling is best effort.
          }
        }
        return envelope.data;
      }).finally(() => {
        if (!scheduled) release();
      }),
    };
    flights.set(key, flight);
    return flight;
  }

  async function loadSnapshot(useProjectionFirst = false): Promise<DownloadRankingSnapshotRead> {
    const current = useProjectionFirst && options.readCurrent
      ? await runFailurePhase('registry_read', options.readCurrent)
      : undefined;
    const loadRegistry = current?.loadSnapshot ?? options.loadRegistry;
    const registry = current ? undefined : await runFailurePhase('registry_read', loadRegistry);
    const registryIdentity = current?.indexSha256 ?? registry?.descriptor.indexSha256;
    if (registryIdentity === undefined) throw new TypeError('Registry identity is unavailable');
    const key = runtimeCacheKey(options.environment, registryIdentity);
    try {
      // The versioned key keeps old disposable entries out of the read path.
      const cached = downloadRankingSnapshotCodec.currentSchema.safeParse(
        await options.cache.get(key),
      );
      const nowMs = now();
      if (
        cached.success
        && cacheFresh(cached.data.data, registryIdentity, nowMs)
      ) {
        const metadata = cacheMetadata(cached.data.data, options.environment, nowMs);
        return current
          ? runFailurePhase(current.hasVerifiedIndex
            ? 'download_counts_projection_hit_warm' : 'download_counts_projection_hit_cold', () => metadata)
          : metadata;
      }
    } catch {
      // Runtime Cache is a disposable read optimization.
    }

    let flight = flights.get(key);
    // The result can be served before the put finishes. A slow put must not
    // extend the snapshot's freshness.
    if (!flight || (flight.snapshot && !cacheFresh(flight.snapshot, registryIdentity, now()))) {
      const pinned = registry ?? await runFailurePhase('registry_read', loadRegistry);
      // Concurrent readers of the same verified Index may already have filled the projection.
      flight = flights.get(key);
      if (!flight || (flight.snapshot && !cacheFresh(flight.snapshot, registryIdentity, now()))) {
        flight = fillSnapshot(key, pinned);
      }
    }
    let snapshot: DownloadRankingSnapshotDataV2;
    try {
      snapshot = await flight.result;
    } catch (cause) {
      // Each caller needs its own report identity even when the authority read
      // was shared; the shared cause keeps the original diagnostics and phase.
      throw new Error('Download count snapshot is unavailable', { cause });
    }
    const metadata = cacheMetadata(snapshot, options.environment, now());
    return current
      ? runFailurePhase(current.hasVerifiedIndex
        ? 'download_counts_projection_miss_warm' : 'download_counts_projection_miss_cold', () => metadata)
      : metadata;
  }

  return Object.freeze({
    async readPage({ pageNumber, pageSize }) {
      if (
        !Number.isSafeInteger(pageNumber)
        || pageNumber < 1
        || !Number.isSafeInteger(pageSize)
        || pageSize < 1
        || pageSize > 100
        || (pageNumber - 1) > Math.floor(Number.MAX_SAFE_INTEGER / pageSize)
      ) {
        throw new TypeError('Download ranking page is invalid');
      }
      const cache = await loadSnapshot();
      const offset = (pageNumber - 1) * pageSize;
      const data = downloadRankingPageDataSchemaV1.parse({
        asOf: cache.snapshot.asOf,
        pn: pageNumber,
        ps: pageSize,
        totalItems: cache.snapshot.rankedPackageIds.length,
        items: cache.snapshot.rankedPackageIds.slice(offset, offset + pageSize).map(
          (packageId, index) => ({
            rank: offset + index + 1,
            packageId,
            downloadCount: cache.snapshot.visiblePackageCounts[packageId]!,
          }),
        ),
      });
      return Object.freeze({ data, cache });
    },
    async readPackage(packageId) {
      const cache = await loadSnapshot(true);
      const downloadCount = cache.snapshot.visiblePackageCounts[packageId];
      if (downloadCount === undefined) {
        const error = new Error('Registry package is unavailable') as Error & {
          code: 'PACKAGE_NOT_FOUND';
        };
        error.code = 'PACKAGE_NOT_FOUND';
        throw error;
      }
      return Object.freeze({
        data: packageDownloadCountDataSchemaV1.parse({
          asOf: cache.snapshot.asOf,
          packageId,
          downloadCount,
        }),
        cache,
      });
    },
    async readPackages(packageIds) {
      if (
        packageIds.length < 1
        || packageIds.length > PackageDownloadCountsMaxItems
        || packageIds.some((packageId, index) => (
          index > 0 && packageIds[index - 1]! >= packageId
        ))
      ) {
        throw new TypeError('Package download count selection is invalid');
      }
      const cache = await loadSnapshot(true);
      const items = packageIds.flatMap((packageId) => {
        const downloadCount = cache.snapshot.visiblePackageCounts[packageId];
        return downloadCount === undefined
          ? []
          : [{ packageId, downloadCount }];
      });
      return Object.freeze({
        data: packageDownloadCountsDataSchemaV1.parse({
          asOf: cache.snapshot.asOf,
          items,
        }),
        cache,
      });
    },
  });
}
