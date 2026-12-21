import 'server-only';

import { sql, type SQL } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageReleaseAssetLineage,
  workshopPackageReleaseEntries,
  workshopPackageReleaseRelations,
  workshopPackageReleases,
  workshopPackages,
  workshopReleasePublicationObjects,
  workshopTrustedCatalogIdentity,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  projectTrustedPackage,
  WorkshopTrustedPackageCatalogIntegrityError,
  type WorkshopCatalogPackageRecord,
  type WorkshopCatalogReleaseEntryRecord,
  type WorkshopCatalogReleaseFacts,
  type WorkshopCatalogReleaseFactsById,
  type WorkshopCatalogReleaseRecord,
} from './trusted-package-catalog';

/** Keep resolver snapshots finite without loading publication or authoring bodies. */
const WORKSHOP_TRUSTED_CATALOG_LIMITS = Object.freeze({
  packages: 10_000,
  releases: 25_000,
  relations: 100_000,
  entries: 250_000,
  assets: 250_000,
});

/**
 * Past this many unknown releases, one complete statement costs less than
 * naming each release.
 */
const MAX_REUSED_CATALOG_NEW_RELEASES = 1_000;

type JsonDates<Row> = {
  [Key in keyof Row]: Row[Key] extends Date | null
    ? string | Extract<Row[Key], null>
    : Row[Key];
};
type ReleaseRow = Omit<WorkshopCatalogReleaseRecord, 'blobIds' | 'relations' | 'entries'>;
type ReleaseStateRow = Pick<ReleaseRow, 'releaseId' | 'packageRecordId' | 'yankedAt'>;
type RelationRow = WorkshopCatalogReleaseRecord['relations'][number] & { releaseId: string };
type EntryRow = Readonly<{
  releaseId: string;
  entryId: string;
  kind: WorkshopCatalogReleaseEntryRecord['kind'];
  operation: WorkshopCatalogReleaseEntryRecord['operation'];
  defaultEnabled: boolean | null;
  targetOwnerId: string | null;
  targetEntryId: string | null;
}>;
type AssetRow = Readonly<{ releaseId: string; blobId: string }>;

/**
 * The persisted catalog rows of one database snapshot, grouped by package.
 * `releaseFacts` holds the immutable facts of exactly these releases.
 */
export type WorkshopTrustedCatalogRecords = Readonly<{
  identity: string;
  packages: readonly Readonly<{
    packageRecord: WorkshopCatalogPackageRecord;
    releases: readonly WorkshopCatalogReleaseRecord[];
  }>[];
  releaseFacts: WorkshopCatalogReleaseFactsById;
}>;

function groupByRelease<Row extends Readonly<{ releaseId: string }>>(
  rows: readonly Row[],
): ReadonlyMap<string, readonly Row[]> {
  const grouped = new Map<string, Row[]>();
  for (const row of rows) {
    const group = grouped.get(row.releaseId);
    if (group) group.push(row);
    else grouped.set(row.releaseId, [row]);
  }
  return grouped;
}

/** The table's shape check makes each operation's own columns present. */
function projectEntryRow(row: EntryRow): WorkshopCatalogReleaseEntryRecord {
  const entryId = 'entry_' + row.entryId;
  if (row.operation === 'replace') {
    if (row.targetOwnerId === null || row.targetEntryId === null) {
      throw new WorkshopTrustedPackageCatalogIntegrityError();
    }
    return {
      entryId,
      kind: row.kind,
      operation: 'replace',
      target: { packageId: row.targetOwnerId, entryId: row.targetEntryId },
    };
  }
  if (row.defaultEnabled === null) throw new WorkshopTrustedPackageCatalogIntegrityError();
  return { entryId, kind: row.kind, operation: 'add', defaultEnabled: row.defaultEnabled };
}

function aggregateRows<Row>(query: SQL): SQL<Row[]> {
  return sql`coalesce((select json_agg(catalog_row)
    from (${query}) as catalog_row), '[]'::json)`;
}

const catalogIdentity = sql<string>`(
  select database_id::text || ':' || revision::text
  from ${workshopTrustedCatalogIdentity} where singleton
)`;

const packageRows = aggregateRows<JsonDates<WorkshopCatalogPackageRecord>>(sql`
  select package_record_id as "packageRecordId", package_id as "packageId",
    type, first_published_at as "firstPublishedAt", deleted_at as "deletedAt"
  from ${workshopPackages}
  order by package_record_id
  limit ${WORKSHOP_TRUSTED_CATALOG_LIMITS.packages + 1}
`);

/** A uuid[] literal: release IDs are UUIDs, which need no quoting. */
function releaseIdArray(releaseIds: readonly string[]): SQL {
  return sql`${'{' + releaseIds.join(',') + '}'}::uuid[]`;
}

/**
 * The immutable facts of every release, or of the named releases. Their
 * projection guards admit only inserts, made with the release itself.
 */
function releaseFactRows(releaseIds?: readonly string[]) {
  const releaseFilter = (column: SQL) => releaseIds === undefined
    ? sql``
    : sql`where ${column} = any(${releaseIdArray(releaseIds)})`;
  return {
    releases: aggregateRows<JsonDates<ReleaseRow>>(sql`
      select r.release_id as "releaseId", r.package_record_id as "packageRecordId",
        r.version, o.sha256 as "artifactSha256",
        r.published_at as "publishedAt", r.yanked_at as "yankedAt"
      from ${workshopPackageReleases} r
      inner join ${workshopReleasePublicationObjects} o on o.object_id = r.artifact_object_id
      ${releaseFilter(sql`r.release_id`)}
      order by r.package_record_id, r.published_at, r.release_id
      limit ${WORKSHOP_TRUSTED_CATALOG_LIMITS.releases + 1}
    `),
    relations: aggregateRows<RelationRow>(sql`
      select release_id as "releaseId", relation_kind as "relationKind",
        target_id as "targetId", version_range as "versionRange"
      from ${workshopPackageReleaseRelations}
      ${releaseFilter(sql`release_id`)}
      order by release_id, relation_kind, target_id
      limit ${WORKSHOP_TRUSTED_CATALOG_LIMITS.relations + 1}
    `),
    entries: aggregateRows<EntryRow>(sql`
      select release_id as "releaseId", entry_id as "entryId", kind, operation,
        default_enabled as "defaultEnabled", target_owner_id as "targetOwnerId",
        target_entry_id as "targetEntryId"
      from ${workshopPackageReleaseEntries}
      ${releaseFilter(sql`release_id`)}
      order by release_id, operation, order_group, ordinal, entry_id
      limit ${WORKSHOP_TRUSTED_CATALOG_LIMITS.entries + 1}
    `),
    assets: aggregateRows<AssetRow>(sql`
      select release_id as "releaseId", blob_id as "blobId"
      from ${workshopPackageReleaseAssetLineage}
      ${releaseFilter(sql`release_id`)}
      order by release_id, asset_id
      limit ${WORKSHOP_TRUSTED_CATALOG_LIMITS.assets + 1}
    `),
  };
}

function requireWithinLimits(
  rows: Partial<Record<keyof typeof WORKSHOP_TRUSTED_CATALOG_LIMITS, readonly unknown[]>>,
): void {
  for (const kind of Object.keys(rows) as (keyof typeof WORKSHOP_TRUSTED_CATALOG_LIMITS)[]) {
    if (rows[kind]!.length > WORKSHOP_TRUSTED_CATALOG_LIMITS[kind]) {
      throw new WorkshopTrustedPackageCatalogIntegrityError();
    }
  }
}

function projectReleaseFacts(rows: Readonly<{
  releases: readonly JsonDates<ReleaseRow>[];
  relations: readonly RelationRow[];
  entries: readonly EntryRow[];
  assets: readonly AssetRow[];
}>): Map<string, WorkshopCatalogReleaseFacts> {
  const relations = groupByRelease(rows.relations);
  const entries = groupByRelease(rows.entries);
  const assets = groupByRelease(rows.assets);
  return new Map(rows.releases.map((release) => [release.releaseId, Object.freeze({
    releaseId: release.releaseId,
    packageRecordId: release.packageRecordId,
    version: release.version,
    artifactSha256: release.artifactSha256,
    publishedAt: new Date(release.publishedAt),
    blobIds: (assets.get(release.releaseId) ?? []).map(({ blobId }) => blobId),
    relations: (relations.get(release.releaseId) ?? []).map((relation) => ({
      relationKind: relation.relationKind,
      targetId: relation.targetId,
      versionRange: relation.versionRange,
    })),
    entries: (entries.get(release.releaseId) ?? []).map(projectEntryRow),
  })]));
}

/** Joins each package with its releases' facts and current availability. */
function groupCatalogRecords(
  identity: string,
  packages: readonly JsonDates<WorkshopCatalogPackageRecord>[],
  releases: readonly JsonDates<ReleaseStateRow>[],
  facts: ReadonlyMap<string, WorkshopCatalogReleaseFacts>,
): WorkshopTrustedCatalogRecords {
  const releasesByPackage = new Map<string, WorkshopCatalogReleaseRecord[]>();
  const releaseFacts = new Map<string, WorkshopCatalogReleaseFacts>();
  for (const release of releases) {
    const fact = facts.get(release.releaseId);
    if (fact === undefined || fact.packageRecordId !== release.packageRecordId) {
      throw new WorkshopTrustedPackageCatalogIntegrityError();
    }
    releaseFacts.set(release.releaseId, fact);
    const projected: WorkshopCatalogReleaseRecord = {
      ...fact,
      yankedAt: release.yankedAt === null ? null : new Date(release.yankedAt),
    };
    const group = releasesByPackage.get(release.packageRecordId);
    if (group) group.push(projected);
    else releasesByPackage.set(release.packageRecordId, [projected]);
  }
  return {
    identity,
    packages: packages.map((row) => ({
      packageRecord: {
        ...row,
        firstPublishedAt: row.firstPublishedAt === null ? null : new Date(row.firstPublishedAt),
        deletedAt: row.deletedAt === null ? null : new Date(row.deletedAt),
      },
      releases: releasesByPackage.get(row.packageRecordId) ?? [],
    })),
    releaseFacts,
  };
}

const integrityFailure = <A, R>(effect: Effect.Effect<A, unknown, R>) => effect.pipe(
  Effect.catchDefect(Effect.fail),
  Effect.catch((error) => Effect.fail(error instanceof WorkshopTrustedPackageCatalogIntegrityError
    ? error
    : new WorkshopTrustedPackageCatalogIntegrityError({ cause: error }))),
);

/** Reads every catalog row in one statement and so one MVCC snapshot. */
const loadCompleteRecords = Effect.fn('validation.load-catalog')(function* (
  transaction: WorkshopDatabaseTransaction,
  identity: SQL<string> = sql`''`,
) {
  return yield* integrityFailure(Effect.gen(function* () {
    // Every bounded subquery and the optional cache identity share this SQL
    // statement's MVCC snapshot, including under Read Committed.
    const [rows] = yield* awaitPort(transaction.select({
      identity,
      packages: packageRows,
      ...releaseFactRows(),
    }).from(sql`(select 1) as catalog_snapshot`));
    requireWithinLimits(rows);
    return groupCatalogRecords(rows.identity, rows.packages, rows.releases, projectReleaseFacts(rows));
  }));
});

/**
 * Reads the mutable package and release state and only the facts of releases
 * `known` lacks. Both statements read the catalog identity, which every
 * committed catalog write advances: equal identities prove that no write
 * committed between their snapshots. Otherwise one complete statement decides.
 */
const loadRecordsReusing = Effect.fn('validation.load-catalog-reusing')(function* (
  transaction: WorkshopDatabaseTransaction,
  known: WorkshopCatalogReleaseFactsById,
) {
  const current = yield* integrityFailure(Effect.gen(function* () {
    const [rows] = yield* awaitPort(transaction.select({
      identity: catalogIdentity,
      packages: packageRows,
      releases: aggregateRows<JsonDates<ReleaseStateRow>>(sql`
        select release_id as "releaseId", package_record_id as "packageRecordId",
          yanked_at as "yankedAt"
        from ${workshopPackageReleases}
        order by package_record_id, published_at, release_id
        limit ${WORKSHOP_TRUSTED_CATALOG_LIMITS.releases + 1}
      `),
    }).from(sql`(select 1) as catalog_state`));
    requireWithinLimits({ packages: rows.packages, releases: rows.releases });
    return rows;
  }));
  const unknownReleaseIds = current.releases
    .filter(({ releaseId }) => !known.has(releaseId))
    .map(({ releaseId }) => releaseId);
  if (unknownReleaseIds.length === 0) {
    return yield* integrityFailure(Effect.sync(() => groupCatalogRecords(
      current.identity, current.packages, current.releases, known,
    )));
  }
  if (unknownReleaseIds.length > MAX_REUSED_CATALOG_NEW_RELEASES) {
    return yield* loadCompleteRecords(transaction, catalogIdentity);
  }
  const added = yield* integrityFailure(Effect.gen(function* () {
    const [rows] = yield* awaitPort(transaction.select({
      identity: catalogIdentity,
      ...releaseFactRows(unknownReleaseIds),
    }).from(sql`(select 1) as catalog_release_facts`));
    return rows;
  }));
  if (added.identity !== current.identity) {
    return yield* loadCompleteRecords(transaction, catalogIdentity);
  }
  return yield* integrityFailure(Effect.sync(() => groupCatalogRecords(
    current.identity,
    current.packages,
    current.releases,
    new Map([...known, ...projectReleaseFacts(added)]),
  )));
});

const loadCatalog = Effect.fn('validation.load-trusted-packages')(function* (
  transaction: WorkshopDatabaseTransaction,
) {
  const records = yield* loadCompleteRecords(transaction);
  return yield* integrityFailure(Effect.sync(() => Object.freeze(records.packages.flatMap((record) => {
    const projected = projectTrustedPackage(record);
    return projected === null ? [] : [projected];
  }))));
});

export function createDrizzleWorkshopTrustedPackageCatalogReadPort() {
  return Object.freeze({
    loadTrustedPackages(transaction: WorkshopDatabaseTransaction) {
      return runPromise(loadCatalog(transaction));
    },
    /**
     * The current rows and their catalog identity. With `known`, the facts of
     * releases recorded there are reused instead of read again.
     */
    loadRecords(
      transaction: WorkshopDatabaseTransaction,
      known?: WorkshopCatalogReleaseFactsById,
    ) {
      return known === undefined || known.size === 0
        ? loadCompleteRecords(transaction, catalogIdentity)
        : loadRecordsReusing(transaction, known);
    },
  });
}
