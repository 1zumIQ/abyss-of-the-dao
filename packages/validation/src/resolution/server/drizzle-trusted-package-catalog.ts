import 'server-only';

import { sql, type SQL } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import {
  workshopPackageReleaseAssetLineage,
  workshopPackageReleaseEntries,
  workshopPackageReleaseRelations,
  workshopPackageReleases,
  workshopPackages,
  workshopReleasePublicationObjects,
  workshopTrustedCatalogIdentity,
} from '@daoyuan/database/workshop/schema';

import {
  projectTrustedPackage,
  WorkshopTrustedPackageCatalogIntegrityError,
  type WorkshopCatalogPackageRecord,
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

type JsonDates<Row> = {
  [Key in keyof Row]: Row[Key] extends Date | null
    ? string | Extract<Row[Key], null>
    : Row[Key];
};
type ReleaseRow = Omit<WorkshopCatalogReleaseRecord, 'blobIds' | 'relations' | 'entries'>;
type RelationRow = WorkshopCatalogReleaseRecord['relations'][number] & { releaseId: string };
type EntryRow = WorkshopCatalogReleaseRecord['entries'][number] & { releaseId: string };
type AssetRow = Readonly<{ releaseId: string; blobId: string }>;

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

function aggregateRows<Row>(query: SQL): SQL<Row[]> {
  return sql`coalesce((select json_agg(catalog_row)
    from (${query}) as catalog_row), '[]'::json)`;
}

async function loadCatalog(
  transaction: WorkshopDatabaseTransaction,
  identity: SQL<string> = sql`''`,
) {
  try {
    // Every bounded subquery and the optional cache identity share this SQL
    // statement's MVCC snapshot, including under Read Committed.
    const [rows] = await transaction.select({
      identity,
      packages: aggregateRows<JsonDates<WorkshopCatalogPackageRecord>>(sql`
        select package_record_id as "packageRecordId", package_id as "packageId",
          type, first_published_at as "firstPublishedAt", deleted_at as "deletedAt"
        from ${workshopPackages}
        order by package_record_id
        limit ${WORKSHOP_TRUSTED_CATALOG_LIMITS.packages + 1}
      `),
      releases: aggregateRows<JsonDates<ReleaseRow>>(sql`
        select r.release_id as "releaseId", r.package_record_id as "packageRecordId",
          r.version, o.sha256 as "artifactSha256",
          r.published_at as "publishedAt", r.yanked_at as "yankedAt"
        from ${workshopPackageReleases} r
        inner join ${workshopReleasePublicationObjects} o on o.object_id = r.artifact_object_id
        order by r.package_record_id, r.published_at, r.release_id
        limit ${WORKSHOP_TRUSTED_CATALOG_LIMITS.releases + 1}
      `),
      relations: aggregateRows<RelationRow>(sql`
        select release_id as "releaseId", relation_kind as "relationKind",
          target_id as "targetId", version_range as "versionRange"
        from ${workshopPackageReleaseRelations}
        order by release_id, relation_kind, target_id
        limit ${WORKSHOP_TRUSTED_CATALOG_LIMITS.relations + 1}
      `),
      entries: aggregateRows<EntryRow>(sql`
        select release_id as "releaseId", entry_id as "entryId", kind,
          default_enabled as "defaultEnabled"
        from ${workshopPackageReleaseEntries}
        order by release_id, order_group, ordinal
        limit ${WORKSHOP_TRUSTED_CATALOG_LIMITS.entries + 1}
      `),
      assets: aggregateRows<AssetRow>(sql`
        select release_id as "releaseId", blob_id as "blobId"
        from ${workshopPackageReleaseAssetLineage}
        order by release_id, asset_id
        limit ${WORKSHOP_TRUSTED_CATALOG_LIMITS.assets + 1}
      `),
    }).from(sql`(select 1) as catalog_snapshot`);

    for (const kind of ['packages', 'releases', 'relations', 'entries', 'assets'] as const) {
      if (rows[kind].length > WORKSHOP_TRUSTED_CATALOG_LIMITS[kind]) {
        throw new WorkshopTrustedPackageCatalogIntegrityError();
      }
    }
    const relations = groupByRelease(rows.relations);
    const entries = groupByRelease(rows.entries);
    const assets = groupByRelease(rows.assets);
    const releasesByPackage = new Map<string, WorkshopCatalogReleaseRecord[]>();
    for (const release of rows.releases) {
      const projected: WorkshopCatalogReleaseRecord = {
        ...release,
        publishedAt: new Date(release.publishedAt),
        yankedAt: release.yankedAt === null ? null : new Date(release.yankedAt),
        blobIds: (assets.get(release.releaseId) ?? []).map(({ blobId }) => blobId),
        relations: (relations.get(release.releaseId) ?? []).map((relation) => ({
          relationKind: relation.relationKind,
          targetId: relation.targetId,
          versionRange: relation.versionRange,
        })),
        entries: (entries.get(release.releaseId) ?? []).map((entry) => ({
          entryId: 'entry_' + entry.entryId,
          kind: entry.kind,
          defaultEnabled: entry.defaultEnabled,
        })),
      };
      const group = releasesByPackage.get(release.packageRecordId);
      if (group) group.push(projected);
      else releasesByPackage.set(release.packageRecordId, [projected]);
    }

    return {
      identity: rows.identity,
      packages: Object.freeze(rows.packages.flatMap((row) => {
        const packageRecord: WorkshopCatalogPackageRecord = {
          ...row,
          firstPublishedAt: row.firstPublishedAt === null ? null : new Date(row.firstPublishedAt),
          deletedAt: row.deletedAt === null ? null : new Date(row.deletedAt),
        };
        const projected = projectTrustedPackage({
          packageRecord,
          releases: releasesByPackage.get(row.packageRecordId) ?? [],
        });
        return projected === null ? [] : [projected];
      })),
    };
  } catch (error) {
    if (error instanceof WorkshopTrustedPackageCatalogIntegrityError) throw error;
    throw new WorkshopTrustedPackageCatalogIntegrityError({ cause: error });
  }
}

export function createDrizzleWorkshopTrustedPackageCatalogReadPort() {
  return Object.freeze({
    async loadTrustedPackages(transaction: WorkshopDatabaseTransaction) {
      return (await loadCatalog(transaction)).packages;
    },
    loadSnapshot(transaction: WorkshopDatabaseTransaction) {
      return loadCatalog(transaction, sql<string>`(
        select database_id::text || ':' || revision::text
        from ${workshopTrustedCatalogIdentity} where singleton
      )`);
    },
  });
}
