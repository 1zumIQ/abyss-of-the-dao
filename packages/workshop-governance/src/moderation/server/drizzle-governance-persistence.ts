import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import {
  workshopPackageGovernanceItemSchemaV1,
  workshopPackageGovernanceReadModelSchemaV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  workshopPackageReleases,
  workshopPackages,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import type { WorkshopPackageGovernancePersistence } from './persistence';

const firstPublishedAtMilliseconds = sql<Date>`date_trunc(
  'milliseconds', ${workshopPackages.firstPublishedAt}
)`.mapWith(workshopPackages.firstPublishedAt);

function queryConditions(
  query: Parameters<
    WorkshopPackageGovernancePersistence<WorkshopDatabaseTransaction>['listPublishedPackages']
  >[1],
): SQL[] {
  const conditions: SQL[] = [isNotNull(workshopPackages.firstPublishedAt)];
  if (query.packageType !== 'all') {
    conditions.push(eq(workshopPackages.type, query.packageType));
  }
  if (query.deletion === 'active') {
    conditions.push(isNull(workshopPackages.deletedAt));
  } else if (query.deletion === 'deleted') {
    conditions.push(isNotNull(workshopPackages.deletedAt));
  }
  if (query.cursor) {
    const cursorTime = new Date(query.cursor.firstPublishedAt);
    conditions.push(or(
      lt(firstPublishedAtMilliseconds, cursorTime),
      and(
        eq(firstPublishedAtMilliseconds, cursorTime),
        gt(workshopPackages.packageId, query.cursor.packageId),
      ),
    )!);
  }
  return conditions;
}

export function createDrizzleWorkshopPackageGovernancePersistence():
WorkshopPackageGovernancePersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async listPublishedPackages(transaction, query) {
      const rows = await transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        packageType: workshopPackages.type,
        ownerPublisherId: workshopPackages.publisherId,
        firstPublishedAt: firstPublishedAtMilliseconds,
        deletedAt: workshopPackages.deletedAt,
        availabilityRevision: workshopPackages.availabilityRevision,
        availabilityUpdatedAt: workshopPackages.availabilityUpdatedAt,
        updatedAt: workshopPackages.updatedAt,
        latestVersion: sql<string>`(
          array_agg(
            ${workshopPackageReleases.version}
            order by ${workshopPackageReleases.publishedAt} desc,
              ${workshopPackageReleases.releaseId} desc
          )
        )[1]`,
        latestPublishedAt: sql<Date>`date_trunc(
          'milliseconds', max(${workshopPackageReleases.publishedAt})
        )`.mapWith(workshopPackageReleases.publishedAt),
        releaseCount: sql<number>`count(*)::integer`,
      }).from(workshopPackages).innerJoin(
        workshopPackageReleases,
        eq(
          workshopPackageReleases.packageRecordId,
          workshopPackages.packageRecordId,
        ),
      ).where(and(...queryConditions(query))).groupBy(
        workshopPackages.packageRecordId,
        workshopPackages.packageId,
        workshopPackages.type,
        workshopPackages.publisherId,
        workshopPackages.firstPublishedAt,
        workshopPackages.deletedAt,
        workshopPackages.availabilityRevision,
        workshopPackages.availabilityUpdatedAt,
        workshopPackages.updatedAt,
      ).orderBy(
        desc(firstPublishedAtMilliseconds),
        asc(workshopPackages.packageId),
      ).limit(query.limit + 1);

      const page = rows.slice(0, query.limit);
      const items = page.map((row) => {
        if (
          row.packageId === null
          || row.firstPublishedAt === null
          || row.latestVersion === null
          || row.latestPublishedAt === null
        ) {
          throw new TypeError('Published Workshop package governance row is incomplete');
        }
        return workshopPackageGovernanceItemSchemaV1.parse({
          packageRecordId: row.packageRecordId,
          packageId: row.packageId,
          packageType: row.packageType,
          ownerPublisherId: row.ownerPublisherId,
          firstPublishedAt: row.firstPublishedAt.toISOString(),
          availability: row.deletedAt === null ? 'available' : 'withdrawn',
          availabilityRevision: row.availabilityRevision,
          availabilityUpdatedAt: row.availabilityUpdatedAt.toISOString(),
          deletedAt: row.deletedAt?.toISOString() ?? null,
          updatedAt: row.updatedAt.toISOString(),
          latestRelease: {
            version: row.latestVersion,
            publishedAt: row.latestPublishedAt.toISOString(),
          },
          releaseCount: row.releaseCount,
        });
      });
      const last = rows.length > query.limit ? items.at(-1) : undefined;
      return workshopPackageGovernanceReadModelSchemaV1.parse({
        items,
        nextCursor: last ? {
          firstPublishedAt: last.firstPublishedAt,
          packageId: last.packageId,
        } : null,
      });
    },
  });
}
