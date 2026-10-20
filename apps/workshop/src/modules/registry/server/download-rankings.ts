import 'server-only';

import { runFailurePhase, runFailurePhaseSync, transferFailurePhase } from '@daoyuan/monitoring/failure-phase';

import {
  DownloadRankingSchemaVersion,
  PackageDownloadCountsMaxItems,
  downloadRankingPageDataSchemaV1,
  downloadRankingSnapshotCodec,
  downloadRankingSnapshotEnvelopeSchemaV1,
  packageDownloadCountDataSchemaV1,
  packageDownloadCountsDataSchemaV1,
  type DownloadRankingPageDataV1,
  type DownloadRankingSnapshotDataV1,
  type PackageDownloadCountDataV1,
  type PackageDownloadCountsDataV1,
} from '@/modules/registry/domain';

import type {
  ArtifactDownloadCountAuthority,
} from './artifact-download-metrics';
import type {
  MaterializedRegistryReader,
  MaterializedRegistrySnapshot,
} from './materialized-registry-reader';

export const DOWNLOAD_RANKING_PROPAGATION_BUDGET_MS = 15_000 as const;
export const DOWNLOAD_RANKING_CACHE_HEADROOM_MS = 4_000 as const;
export const DOWNLOAD_RANKING_MAX_SHARED_AGE_SECONDS = 11 as const;

export type DownloadRankingRuntimeCacheBoundary = Readonly<{
  get(key: string): Promise<unknown | null | undefined>;
  set(
    key: string,
    value: unknown,
    options?: Readonly<{ name?: string; tags?: string[]; ttl?: number }>,
  ): Promise<void>;
}>;

export type DownloadRankingBackgroundScheduler = Readonly<{
  schedule(task: () => Promise<void>): void;
}>;

export type DownloadRankingSnapshotRead = Readonly<{
  snapshot: DownloadRankingSnapshotDataV1;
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

const flights = new Map<string, Promise<DownloadRankingSnapshotEnvelope>>();

function runtimeCacheKey(
  environment: 'preview' | 'production',
  registryIdentity: string,
): string {
  return [
    'workshop',
    'artifact-download-rankings',
    'v1',
    `schema-${DownloadRankingSchemaVersion}`,
    environment,
    registryIdentity,
  ].join(':');
}

export function downloadRankingCacheTag(
  environment: 'preview' | 'production',
): string {
  return `workshop-artifact-download-rankings:v1:${environment}`;
}

function projectSnapshot(
  registry: MaterializedRegistrySnapshot,
  counts: Awaited<ReturnType<ArtifactDownloadCountAuthority['readSnapshot']>>,
): DownloadRankingSnapshotEnvelope {
  const rankedItems: Array<{ packageId: string; downloadCount: number }> = [];
  const visiblePackageCounts: Record<string, number> = {};
  for (const workshopPackage of registry.index.packages) {
    if (workshopPackage.availability !== 'available') continue;
    const downloadCount = counts.counts.get(workshopPackage.packageId) ?? 0;
    visiblePackageCounts[workshopPackage.packageId] = downloadCount;
    if (workshopPackage.releases.some(({ availability }) => availability === 'available')) {
      rankedItems.push({ packageId: workshopPackage.packageId, downloadCount });
    }
  }
  rankedItems.sort((left, right) => (
    right.downloadCount - left.downloadCount
    || (left.packageId < right.packageId ? -1 : left.packageId > right.packageId ? 1 : 0)
  ));
  return downloadRankingSnapshotCodec.encode({
    asOf: counts.asOf,
    registryIdentity: registry.descriptor.indexSha256,
    rankedItems,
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
  snapshot: DownloadRankingSnapshotDataV1,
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
  snapshot: DownloadRankingSnapshotDataV1,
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
  counts: ArtifactDownloadCountAuthority;
  cache: DownloadRankingRuntimeCacheBoundary;
  background: DownloadRankingBackgroundScheduler;
  now?: () => number;
}>): DownloadRankingService {
  const now = options.now ?? Date.now;

  async function loadSnapshot(): Promise<DownloadRankingSnapshotRead> {
    const registry = await runFailurePhase('registry_read', () => options.loadRegistry());
    const registryIdentity = registry.descriptor.indexSha256;
    const key = runtimeCacheKey(options.environment, registryIdentity);
    const nowMs = now();
    try {
      // This disposable cache has one shipped envelope version and no
      // migration. Its owning schema validates the entire projection once.
      const cached = downloadRankingSnapshotEnvelopeSchemaV1.safeParse(
        await options.cache.get(key),
      );
      if (
        cached.success
        && cacheFresh(cached.data.data, registryIdentity, nowMs)
      ) {
        return cacheMetadata(cached.data.data, options.environment, nowMs);
      }
    } catch {
      // Runtime Cache is a disposable read optimization.
    }

    const flightKey = `${options.environment}:${registryIdentity}`;
    let flight = flights.get(flightKey);
    if (!flight) {
      flight = runFailurePhase('download_counts_snapshot', () => (
        options.counts.readSnapshot()
      )).then((counts) => (
        runFailurePhaseSync('download_counts_projection', () => (
          projectSnapshot(registry, counts)
        ))
      )).finally(() => {
        if (flights.get(flightKey) === flight) flights.delete(flightKey);
      });
      flights.set(flightKey, flight);
    }
    let envelope: DownloadRankingSnapshotEnvelope;
    try {
      envelope = await flight;
    } catch (cause) {
      // Each caller needs its own report identity even when the authority read
      // was shared. Preserve safe diagnostics without exposing provider detail.
      const error = new Error('Download count snapshot is unavailable');
      transferFailurePhase(cause, error);
      throw error;
    }
    const snapshot = envelope.data;
    const metadata = cacheMetadata(snapshot, options.environment, now());
    if (metadata.sharedMaxAgeSeconds > 0) {
      try {
        options.background.schedule(async () => {
          try {
            await options.cache.set(
              key,
              envelope,
              {
                name: 'workshop-artifact-download-rankings',
                tags: [metadata.cacheTag],
                ttl: metadata.sharedMaxAgeSeconds,
              },
            );
          } catch {
            // A failed cache write never changes a successful authority read.
          }
        });
      } catch {
        // Scheduling is best effort.
      }
    }
    return metadata;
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
        totalItems: cache.snapshot.rankedItems.length,
        items: cache.snapshot.rankedItems.slice(offset, offset + pageSize).map(
          (item, index) => ({
            rank: offset + index + 1,
            ...item,
          }),
        ),
      });
      return Object.freeze({ data, cache });
    },
    async readPackage(packageId) {
      const cache = await loadSnapshot();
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
      const cache = await loadSnapshot();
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
