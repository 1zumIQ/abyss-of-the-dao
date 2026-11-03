import 'server-only';

import { asc, eq } from 'drizzle-orm';

import { workshopEntryOrderGroup } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import {
  workshopPackageReleaseAssetLineage,
  workshopPackageReleaseEntries,
  workshopPackageReleaseRelations,
  workshopPackageReleases,
  workshopPackages,
  workshopReleasePublicationObjects,
} from '@daoyuan/database/workshop/schema';

import {
  projectTrustedPackage,
  WorkshopTrustedPackageCatalogIntegrityError,
  type WorkshopCatalogPackageRecord,
  type WorkshopCatalogReleaseRecord,
  type WorkshopTrustedPackageCatalogReadPort,
} from './trusted-package-catalog';

/**
 * Resolver snapshots are intentionally finite. Crossing a limit fails closed
 * instead of turning one request into an unbounded catalog materialization.
 */
const WORKSHOP_TRUSTED_CATALOG_LIMITS = Object.freeze({
  packages: 10_000,
  releases: 25_000,
  relations: 100_000,
  entries: 250_000,
  assets: 250_000,
});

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

function requireWithinLimit(rows: readonly unknown[], limit: number): void {
  if (rows.length > limit) throw new WorkshopTrustedPackageCatalogIntegrityError();
}

async function readCatalogRows(transaction: WorkshopDatabaseTransaction) {
  // Five bounded reads preserve one transaction snapshot without loading the
  // authoring snapshot, build envelope, manifest, entry body, or asset URLs.
  const packageRows = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    type: workshopPackages.type,
    firstPublishedAt: workshopPackages.firstPublishedAt,
    deletedAt: workshopPackages.deletedAt,
  }).from(workshopPackages).orderBy(asc(workshopPackages.packageRecordId))
    .limit(WORKSHOP_TRUSTED_CATALOG_LIMITS.packages + 1);
  requireWithinLimit(packageRows, WORKSHOP_TRUSTED_CATALOG_LIMITS.packages);

  const releaseRows = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
    artifactSha256: workshopReleasePublicationObjects.sha256,
    publishedAt: workshopPackageReleases.publishedAt,
    yankedAt: workshopPackageReleases.yankedAt,
  }).from(workshopPackageReleases).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
  ).innerJoin(
    workshopReleasePublicationObjects,
    eq(workshopReleasePublicationObjects.objectId, workshopPackageReleases.artifactObjectId),
  ).orderBy(
    asc(workshopPackageReleases.packageRecordId),
    asc(workshopPackageReleases.publishedAt),
    asc(workshopPackageReleases.releaseId),
  ).limit(WORKSHOP_TRUSTED_CATALOG_LIMITS.releases + 1);
  requireWithinLimit(releaseRows, WORKSHOP_TRUSTED_CATALOG_LIMITS.releases);

  const relationRows = await transaction.select({
    releaseId: workshopPackageReleaseRelations.releaseId,
    packageRecordId: workshopPackageReleaseRelations.packageRecordId,
    relationKind: workshopPackageReleaseRelations.relationKind,
    targetKind: workshopPackageReleaseRelations.targetKind,
    targetId: workshopPackageReleaseRelations.targetId,
    targetPackageRecordId: workshopPackageReleaseRelations.targetPackageRecordId,
    versionRange: workshopPackageReleaseRelations.versionRange,
  }).from(workshopPackageReleaseRelations).orderBy(
    asc(workshopPackageReleaseRelations.releaseId),
    asc(workshopPackageReleaseRelations.relationKind),
    asc(workshopPackageReleaseRelations.targetId),
  ).limit(WORKSHOP_TRUSTED_CATALOG_LIMITS.relations + 1);
  requireWithinLimit(relationRows, WORKSHOP_TRUSTED_CATALOG_LIMITS.relations);

  const entryRows = await transaction.select({
    releaseId: workshopPackageReleaseEntries.releaseId,
    packageRecordId: workshopPackageReleaseEntries.packageRecordId,
    entryId: workshopPackageReleaseEntries.entryId,
    kind: workshopPackageReleaseEntries.kind,
    defaultEnabled: workshopPackageReleaseEntries.defaultEnabled,
    orderGroup: workshopPackageReleaseEntries.orderGroup,
    ordinal: workshopPackageReleaseEntries.ordinal,
  }).from(workshopPackageReleaseEntries).orderBy(
    asc(workshopPackageReleaseEntries.releaseId),
    asc(workshopPackageReleaseEntries.orderGroup),
    asc(workshopPackageReleaseEntries.ordinal),
  ).limit(WORKSHOP_TRUSTED_CATALOG_LIMITS.entries + 1);
  requireWithinLimit(entryRows, WORKSHOP_TRUSTED_CATALOG_LIMITS.entries);

  const assetRows = await transaction.select({
    releaseId: workshopPackageReleaseAssetLineage.releaseId,
    packageRecordId: workshopPackageReleaseAssetLineage.packageRecordId,
    assetId: workshopPackageReleaseAssetLineage.assetId,
    blobId: workshopPackageReleaseAssetLineage.blobId,
  }).from(workshopPackageReleaseAssetLineage).orderBy(
    asc(workshopPackageReleaseAssetLineage.releaseId),
    asc(workshopPackageReleaseAssetLineage.assetId),
  ).limit(WORKSHOP_TRUSTED_CATALOG_LIMITS.assets + 1);
  requireWithinLimit(assetRows, WORKSHOP_TRUSTED_CATALOG_LIMITS.assets);

  return { packageRows, releaseRows, relationRows, entryRows, assetRows };
}

export function createDrizzleWorkshopTrustedPackageCatalogReadPort():
WorkshopTrustedPackageCatalogReadPort<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async loadTrustedPackages(transaction: WorkshopDatabaseTransaction) {
      try {
        const rows = await readCatalogRows(transaction);
        const packages = rows.packageRows.map((row): WorkshopCatalogPackageRecord => {
          if (row.packageId === null) {
            throw new WorkshopTrustedPackageCatalogIntegrityError();
          }
          return { ...row, packageId: row.packageId };
        });
        const packageByRecordId = new Map(packages.map((row) => [
          row.packageRecordId,
          row,
        ]));
        const releaseById = new Map(rows.releaseRows.map((row) => [row.releaseId, row]));
        if (
          packageByRecordId.size !== packages.length
          || releaseById.size !== rows.releaseRows.length
          || rows.releaseRows.some((release) => (
            packageByRecordId.get(release.packageRecordId)?.packageId !== release.packageId
          ))
          || rows.relationRows.some((row) => (
            releaseById.get(row.releaseId)?.packageRecordId !== row.packageRecordId
            || (row.targetKind === 'component' && row.targetPackageRecordId !== null)
            || (row.targetKind === 'package' && (
              row.targetPackageRecordId === null
              || packageByRecordId.get(row.targetPackageRecordId)?.packageId !== row.targetId
            ))
          ))
          || rows.entryRows.some((row) => (
            releaseById.get(row.releaseId)?.packageRecordId !== row.packageRecordId
            || row.orderGroup !== workshopEntryOrderGroup(row.kind)
          ))
          || rows.assetRows.some((row) => (
            releaseById.get(row.releaseId)?.packageRecordId !== row.packageRecordId
          ))
        ) {
          throw new WorkshopTrustedPackageCatalogIntegrityError();
        }

        const relations = groupByRelease(rows.relationRows);
        const entries = groupByRelease(rows.entryRows);
        const assets = groupByRelease(rows.assetRows);
        const releasesByPackage = new Map<string, WorkshopCatalogReleaseRecord[]>();
        for (const release of rows.releaseRows) {
          if (release.artifactSha256 === null) {
            throw new WorkshopTrustedPackageCatalogIntegrityError();
          }
          const projected: WorkshopCatalogReleaseRecord = {
            ...release,
            artifactSha256: release.artifactSha256,
            blobIds: (assets.get(release.releaseId) ?? []).map(({ blobId }) => blobId),
            relations: (relations.get(release.releaseId) ?? []).map((relation) => ({
              relationKind: relation.relationKind,
              targetId: relation.targetId,
              versionRange: relation.versionRange,
            })),
            entries: (entries.get(release.releaseId) ?? []).map((entry) => ({
              entryId: `entry_${entry.entryId}`,
              kind: entry.kind,
              defaultEnabled: entry.defaultEnabled,
            })),
          };
          const group = releasesByPackage.get(release.packageRecordId);
          if (group) group.push(projected);
          else releasesByPackage.set(release.packageRecordId, [projected]);
        }

        return Object.freeze(packages.flatMap((packageRecord) => {
          const projected = projectTrustedPackage({
          packageRecord,
          releases: releasesByPackage.get(packageRecord.packageRecordId) ?? [],
        });
          return projected === null ? [] : [projected];
        }));
      } catch (error) {
        if (error instanceof WorkshopTrustedPackageCatalogIntegrityError) throw error;
        throw new WorkshopTrustedPackageCatalogIntegrityError({ cause: error });
      }
    },
  });
}
