import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopAdminSearchPattern } from '@daoyuan/workshop-governance/identity/domain';
import {
  workshopPackageGovernanceReadModelSchemaV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  workshopPackageReleases,
  workshopPackages,
  workshopPublisherProfiles,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { WorkshopPackageGovernancePersistence } from './persistence';

type ListPublishedPackagesQuery = Parameters<
  WorkshopPackageGovernancePersistence<WorkshopDatabaseTransaction>['listPublishedPackages']
>[1];

const firstPublishedAtMilliseconds = sql<Date>`date_trunc(
  'milliseconds', ${workshopPackages.firstPublishedAt}
)`.mapWith(workshopPackages.firstPublishedAt);

/**
 * A work's most recently published release, which names it. The window
 * counts every release of the work before the limit keeps the latest.
 */
function latestReleaseOfEachPackage(transaction: WorkshopDatabaseTransaction) {
  return transaction.select({
    version: workshopPackageReleases.version,
    displayName: workshopPackageReleases.displayName,
    releaseCount: sql<number>`(count(*) over ())::integer`.as('release_count'),
  }).from(workshopPackageReleases).where(
    eq(workshopPackageReleases.packageRecordId, workshopPackages.packageRecordId),
  ).orderBy(
    desc(workshopPackageReleases.publishedAt),
    desc(workshopPackageReleases.releaseId),
  ).limit(1).as('latest_release');
}

function queryConditions(
  query: ListPublishedPackagesQuery,
  latestRelease: ReturnType<typeof latestReleaseOfEachPackage>,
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
  if (query.search) {
    const pattern = workshopAdminSearchPattern(query.search);
    conditions.push(or(
      ilike(latestRelease.displayName, pattern),
      ilike(workshopPublisherProfiles.lastKnownDisplayName, pattern),
      ilike(workshopPackages.packageId, pattern),
    )!);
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
    listPublishedPackages(transaction, query) {
      return runPromise(Effect.gen(function* () {
        const latestRelease = latestReleaseOfEachPackage(transaction);
        const rows = yield* awaitPort(transaction.select({
          packageRecordId: workshopPackages.packageRecordId,
          packageId: workshopPackages.packageId,
          packageType: workshopPackages.type,
          publisherDisplayName: workshopPublisherProfiles.lastKnownDisplayName,
          firstPublishedAt: firstPublishedAtMilliseconds,
          deletedAt: workshopPackages.deletedAt,
          availabilityRevision: workshopPackages.availabilityRevision,
          availabilityUpdatedAt: workshopPackages.availabilityUpdatedAt,
          title: latestRelease.displayName,
          latestVersion: latestRelease.version,
          releaseCount: latestRelease.releaseCount,
        }).from(workshopPackages)
          .innerJoinLateral(latestRelease, sql`true`)
          .leftJoin(
            workshopPublisherProfiles,
            eq(workshopPublisherProfiles.profileId, workshopPackages.ownerProfileId),
          )
          .where(and(...queryConditions(query, latestRelease)))
          .orderBy(
            desc(firstPublishedAtMilliseconds),
            asc(workshopPackages.packageId),
          ).limit(query.limit + 1));

        const page = rows.slice(0, query.limit);
        const items = page.map((row) => {
          if (row.firstPublishedAt === null) {
            throw new TypeError('Published Workshop package governance row is incomplete');
          }
          return {
            packageRecordId: row.packageRecordId,
            packageId: row.packageId,
            packageType: row.packageType,
            title: row.title,
            publisherDisplayName: row.publisherDisplayName,
            firstPublishedAt: row.firstPublishedAt.toISOString(),
            latestVersion: row.latestVersion,
            releaseCount: row.releaseCount,
            availability: row.deletedAt === null ? 'available' : 'withdrawn',
            availabilityRevision: row.availabilityRevision,
            availabilityUpdatedAt: row.availabilityUpdatedAt.toISOString(),
          };
        });
        const last = rows.length > query.limit ? items.at(-1) : undefined;
        // The one validation of this read model; the service and route send it as is.
        return workshopPackageGovernanceReadModelSchemaV1.parse({
          items,
          nextCursor: last ? {
            firstPublishedAt: last.firstPublishedAt,
            packageId: last.packageId,
          } : null,
        });
      }));
    },
  });
}
