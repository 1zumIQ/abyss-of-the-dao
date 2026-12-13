import 'server-only';

import type { RuntimeCache } from '@daoyuan/cache/contracts';
import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';
import { runServerEffect, withFailurePhase } from '@daoyuan/monitoring/effect';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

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
  MaterializedRegistrySnapshot,
} from './materialized/registry-reader';
import { portStep } from '@daoyuan/effect-kit/ports';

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

function isNewerSnapshot(
  candidate: DownloadRankingSnapshotDataV2,
  current: DownloadRankingSnapshotDataV2,
): boolean {
  const candidateMs = Date.parse(candidate.asOf);
  const currentMs = Date.parse(current.asOf);
  if (candidateMs !== currentMs) return candidateMs > currentMs;

  // The same Index has the same visible packages. Atomic Redis reads in one
  // millisecond can differ only by increments between the two reads.
  let increased = false;
  for (const [packageId, count] of Object.entries(current.visiblePackageCounts)) {
    const next = candidate.visiblePackageCounts[packageId];
    if (next === undefined || next < count) return false;
    if (next > count) increased = true;
  }
  return increased;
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

/** A Runtime Cache failure: the rankings are still served, from the authority. */
function reportDownloadRankingCacheFailure(error: unknown, operation: string): void {
  reportWorkshopFailure(error, {
    level: 'warning',
    boundary: 'http',
    subsystem: 'registry',
    operation,
    retryable: true,
  });
}

export function createDownloadRankingService(options: Readonly<{
  environment: 'preview' | 'production';
  readCurrent: () => Promise<AuthenticatedRegistryCurrent>;
  counts: ArtifactDownloadCountAuthority;
  cache: RuntimeCache;
  background: DownloadRankingBackgroundScheduler;
  now?: () => number;
}>): DownloadRankingService {
  const now = options.now ?? Date.now;
  // The last snapshot this isolate validated from the Runtime Cache or
  // projected itself. Reusing it is a Runtime Cache hit without the read and
  // full-snapshot validation: the same freshness rule binds it to the current
  // Index and its own authority time.
  let latest: DownloadRankingSnapshotDataV2 | undefined;

  function freshLatest(registryIdentity: string, nowMs: number) {
    return latest && cacheFresh(latest, registryIdentity, nowMs) ? latest : undefined;
  }

  const fillSnapshot = Effect.fn('registry.download-rankings.fill-snapshot')(function* (
    key: string,
    registry: MaterializedRegistrySnapshot,
  ): Effect.fn.Return<DownloadRankingSnapshotDataV2, unknown> {
    const counts = yield* portStep(() => options.counts.readSnapshot()).pipe(
      withFailurePhase('download_counts_snapshot'),
    );
    const envelope = yield* Effect.sync(() => projectSnapshot(registry, counts)).pipe(
      Effect.catchDefect(Effect.fail),
      withFailurePhase('download_counts_projection'),
    );
    const nowMs = now();
    const settled = freshLatest(registry.descriptor.indexSha256, nowMs);
    if (settled && !isNewerSnapshot(envelope.data, settled)) return settled;
    latest = envelope.data;
    if (sharedMaxAgeSeconds(Date.parse(envelope.data.asOf), nowMs) > 0) {
      const writeCache = Effect.gen(function* () {
        if (latest !== envelope.data) return;
        const metadata = cacheMetadata(envelope.data, options.environment, now());
        if (metadata.sharedMaxAgeSeconds <= 0) return;
        yield* portStep(() => options.cache.set(key, envelope, {
          name: 'workshop-artifact-download-rankings',
          tags: [metadata.cacheTag],
          ttl: metadata.sharedMaxAgeSeconds,
        }));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        // A failed cache write never changes a successful authority read;
        // later reads miss the cache until one write succeeds.
        Effect.catch((error) => Effect.sync(
          () => reportDownloadRankingCacheFailure(error, 'write_download_rankings_cache'),
        )),
      );
      try {
        options.background.schedule(() => runPromise(writeCache));
      } catch (error) {
        // Scheduling is best effort: this read is already answered.
        reportDownloadRankingCacheFailure(error, 'schedule_download_rankings_cache_write');
      }
    }
    return envelope.data;
  });

  const loadSnapshot = Effect.fn('registry.download-rankings.load-snapshot')(function* (): Effect.fn.Return<
    DownloadRankingSnapshotRead,
    unknown
  > {
    const current = yield* portStep(() => options.readCurrent()).pipe(withFailurePhase('registry_read'));
    const registryIdentity = current.indexSha256;
    const served = (snapshot: DownloadRankingSnapshotDataV2, nowMs: number, hit: boolean) => {
      const metadata = cacheMetadata(snapshot, options.environment, nowMs);
      const phase = hit
        ? current.hasVerifiedIndex ? 'download_counts_projection_hit_warm' : 'download_counts_projection_hit_cold'
        : current.hasVerifiedIndex ? 'download_counts_projection_miss_warm' : 'download_counts_projection_miss_cold';
      return Effect.succeed(metadata).pipe(withFailurePhase(phase));
    };
    let nowMs = now();
    const remembered = freshLatest(registryIdentity, nowMs);
    if (remembered) return yield* served(remembered, nowMs, true);

    const key = runtimeCacheKey(options.environment, registryIdentity);
    const cachedValue = yield* portStep(() => options.cache.get(key)).pipe(
      // Runtime Cache is a disposable read optimization: the read goes on to
      // the authority. Only the cache read itself is reported as one.
      Effect.catch((error) => Effect.sync((): unknown => {
        reportDownloadRankingCacheFailure(error, 'read_download_rankings_cache');
        return undefined;
      })),
    );
    // The versioned key keeps old disposable entries out of the read path.
    const cached = downloadRankingSnapshotCodec.currentSchema.safeParse(cachedValue);
    nowMs = now();
    if (cached.success && cacheFresh(cached.data.data, registryIdentity, nowMs)) {
      const settled = freshLatest(registryIdentity, nowMs);
      if (settled && !isNewerSnapshot(cached.data.data, settled)) return yield* served(settled, nowMs, true);
      latest = cached.data.data;
      return yield* served(cached.data.data, nowMs, true);
    }

    const registry = yield* portStep(() => current.loadSnapshot()).pipe(withFailurePhase('registry_read'));
    // Another request may have finished its projection while the Index was loading.
    nowMs = now();
    const filled = freshLatest(registryIdentity, nowMs);
    if (filled) return yield* served(filled, nowMs, false);

    const snapshot = yield* fillSnapshot(key, registry);
    return yield* served(snapshot, now(), false);
  });

  return Object.freeze({
    readPage: ({ pageNumber, pageSize }) => runServerEffect(Effect.gen(function* () {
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
      const cache = yield* loadSnapshot();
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
    })),
    readPackage: (packageId) => runServerEffect(Effect.gen(function* () {
      const cache = yield* loadSnapshot();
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
    })),
    readPackages: (packageIds) => runServerEffect(Effect.gen(function* () {
      if (
        packageIds.length < 1
        || packageIds.length > PackageDownloadCountsMaxItems
        || packageIds.some((packageId, index) => (
          index > 0 && packageIds[index - 1]! >= packageId
        ))
      ) {
        throw new TypeError('Package download count selection is invalid');
      }
      const cache = yield* loadSnapshot();
      // The current Index decides which packages have a count. A package a
      // browser's pinned, older generation still lists but the current one
      // withdrew is left out of a successful response, never counted as zero.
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
    })),
  });
}
