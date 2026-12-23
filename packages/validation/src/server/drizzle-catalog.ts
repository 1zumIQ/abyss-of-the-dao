import 'server-only';

import { eq } from 'drizzle-orm';

import {
  loadTrustedCatalogRecords,
  type WorkshopTrustedCatalogRecords,
} from '@daoyuan/validation/resolution/server/drizzle-trusted-package-catalog';
import {
  listTrustedCatalogPackages,
  loadPublishedTrustedCardManifests,
  parseTrustedCatalogPackage,
} from '@daoyuan/validation/resolution/server/published-catalog';
import {
  projectTrustedPackage,
  WorkshopTrustedPackageCatalogIntegrityError,
  type WorkshopCatalogReleaseFactsById,
} from '@daoyuan/validation/resolution/server/trusted-package-catalog';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopTrustedCatalogIdentity } from '@daoyuan/database/workshop/schema';
import type { TrustedCardManifestV1, TrustedPackageV2 } from '@daoyuan/domain/resolution/contracts';
import { WorkshopValidationError } from '@daoyuan/validation/domain';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { CanonicalJsonTexts } from '@daoyuan/schema/canonical-json';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import {
  freezeWorkshopValidationCatalog,
  type FrozenWorkshopValidationCatalog,
  type WorkshopValidationCatalogPort,
} from './catalog';

const MAX_CACHED_CANONICAL_BYTES = 8 * 1024 * 1024;

/**
 * One package's catalog value, kept while the facts it was projected from are
 * unchanged. Opening-only packages project to no value.
 */
type CatalogPackagePart = Readonly<{ key: string; value: TrustedPackageV2 | null }>;

type CachedCatalog = Readonly<{
  identity: string;
  catalog: FrozenWorkshopValidationCatalog;
  /** The immutable facts of the catalog's releases, reused by the next revision. */
  releaseFacts: WorkshopCatalogReleaseFactsById;
  /** Parts by package record ID, reused by the next revision. */
  packages: ReadonlyMap<string, CatalogPackagePart>;
}>;

// One frozen projection per database binding, at most two bindings and 8 MiB of
// canonical content in total. No TTL: every hit verifies the transaction's identity.
const cachedCatalogs = new Map<string, CachedCatalog>();
// Canonical texts of frozen package values and CardManifest lists. Entries
// leave with the values once no cached catalog holds them.
const canonicalTexts = new CanonicalJsonTexts();

const readIdentity = Effect.fn('validation.read-identity')(function* (transaction: WorkshopDatabaseTransaction): Effect.fn.Return<string, unknown> {
  const [identity] = yield* awaitPort(transaction.select({
    databaseId: workshopTrustedCatalogIdentity.databaseId,
    revision: workshopTrustedCatalogIdentity.revision,
  }).from(workshopTrustedCatalogIdentity)
    .where(eq(workshopTrustedCatalogIdentity.singleton, true)));
  if (!identity) return yield* Effect.fail(new Error('The trusted Workshop catalog identity is unavailable'));
  return `${identity.databaseId}:${identity.revision}`;
});

function cacheCatalog(namespace: string, entry: CachedCatalog): void {
  const { canonicalBytes } = entry.catalog;
  cachedCatalogs.delete(namespace);
  if (canonicalBytes > MAX_CACHED_CANONICAL_BYTES) return;
  let cachedCanonicalBytes = [...cachedCatalogs.values()]
    .reduce((total, cached) => total + cached.catalog.canonicalBytes, 0);
  while (cachedCatalogs.size >= 2
    || cachedCanonicalBytes + canonicalBytes > MAX_CACHED_CANONICAL_BYTES) {
    const [oldest, cached] = cachedCatalogs.entries().next().value!;
    cachedCanonicalBytes -= cached.catalog.canonicalBytes;
    cachedCatalogs.delete(oldest);
  }
  cachedCatalogs.set(namespace, entry);
}

/** Release facts are immutable per release ID; the rest of the key can change. */
function packagePartKey(record: WorkshopTrustedCatalogRecords['packages'][number]): string {
  const { packageRecord } = record;
  return JSON.stringify([
    packageRecord.packageId,
    packageRecord.type,
    packageRecord.firstPublishedAt?.getTime() ?? null,
    packageRecord.deletedAt?.getTime() ?? null,
    record.releases.map(({ releaseId, yankedAt }) => [releaseId, yankedAt?.getTime() ?? null]),
  ]);
}

function packagePart(
  record: WorkshopTrustedCatalogRecords['packages'][number],
  previous: CatalogPackagePart | undefined,
): CatalogPackagePart {
  const key = packagePartKey(record);
  if (previous?.key === key) return previous;
  const projected = projectTrustedPackage(record);
  if (projected === null) return { key, value: null };
  const value = parseTrustedCatalogPackage(projected);
  canonicalTexts.record(value);
  return { key, value };
}

function frozenCardManifests(
  cardManifests: readonly TrustedCardManifestV1[],
): TrustedCardManifestV1[] {
  // The loader keeps one parsed list per isolate; its text is serialized once.
  const frozen = deepFreeze(cardManifests) as TrustedCardManifestV1[];
  canonicalTexts.record(frozen);
  return frozen;
}

/** The next catalog value; packages whose facts are unchanged keep their previous value. */
function assembleCatalog(
  records: WorkshopTrustedCatalogRecords,
  cardManifests: readonly TrustedCardManifestV1[],
  reuse: CachedCatalog | undefined,
): CachedCatalog {
  const packages = new Map<string, CatalogPackagePart>();
  for (const record of records.packages) {
    const { packageRecordId } = record.packageRecord;
    packages.set(packageRecordId, packagePart(record, reuse?.packages.get(packageRecordId)));
  }
  return {
    identity: records.identity,
    catalog: freezeWorkshopValidationCatalog({
      cardManifests: frozenCardManifests(cardManifests),
      packages: listTrustedCatalogPackages(
        [...packages.values()].flatMap(({ value }) => value === null ? [] : [value]),
      ),
    }, canonicalTexts),
    releaseFacts: records.releaseFacts,
    packages,
  };
}

/** A synchronous helper whose throw is this read's failure: stored rows or configuration it cannot use. */
const step = <A>(run: () => A) => Effect.try({ try: run, catch: (cause) => cause });

/**
 * Names the frozen-catalog cache slot of the configured database binding. The
 * database provider owns it; the transaction's catalog identity completes the key.
 */
export type WorkshopValidationCatalogCacheNamespace = (
  environment: Readonly<Record<string, string | undefined>>,
) => string;

/**
 * The current trusted catalog of a Drizzle transaction. An unchanged identity
 * returns the cached catalog. A changed one reads the mutable catalog state
 * and only new releases' facts, and serializes only packages whose facts changed.
 */
export function createDrizzleWorkshopValidationCatalogPort(
  resolveCacheNamespace: WorkshopValidationCatalogCacheNamespace,
  environment: Readonly<Record<string, string | undefined>> = process.env,
):
  WorkshopValidationCatalogPort<WorkshopDatabaseTransaction> {
  return Object.freeze({
    readCurrent: promiseFunction(Effect.fn('validation.read-current-catalog')(function* (
      transaction: WorkshopDatabaseTransaction,
    ): Effect.fn.Return<FrozenWorkshopValidationCatalog, unknown> {
      return yield* Effect.gen(function* () {
        const namespace = yield* step(() => resolveCacheNamespace(environment));
        const identity = yield* readIdentity(transaction);
        const cached = cachedCatalogs.get(namespace);
        if (cached?.identity === identity) return cached.catalog;

        const build = (reuse: CachedCatalog | undefined) => Effect.gen(function* () {
          const records = yield* loadTrustedCatalogRecords(transaction, reuse?.releaseFacts);
          const cardManifests = yield* portStep(loadPublishedTrustedCardManifests);
          return yield* step(() => assembleCatalog(records, cardManifests, reuse));
        });
        // Reused facts rest on the release projection guards. Should they ever
        // disagree with the current rows, one complete read decides.
        const entry = cached === undefined
          ? yield* build(undefined)
          : yield* build(cached).pipe(Effect.catchIf(
              (error) => error instanceof WorkshopTrustedPackageCatalogIntegrityError,
              (error) => {
                reportWorkshopFailure(error, {
                  boundary: 'maintenance',
                  subsystem: 'validation',
                  operation: 'reuse_trusted_catalog',
                  level: 'warning',
                });
                return build(undefined);
              },
            ));
        cacheCatalog(namespace, entry);
        return entry.catalog;
      }).pipe(
        Effect.mapError((error) => error instanceof WorkshopValidationError
          ? error
          : new WorkshopValidationError('CATALOG_SNAPSHOT_FAILED',
              'The current trusted Workshop catalog could not be frozen', { cause: error })),
      );
    })),
  });
}
