import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import {
  workshopPackageReleaseGovernanceItemSchemaV1,
  workshopPackageReleaseGovernancePackageSchemaV1,
  workshopPackageReleaseGovernanceReadModelSchemaV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  workshopPackageReleases,
  workshopPackages,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  desc,
  eq,
  isNotNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import type { WorkshopPackageReleaseReadPersistence } from './persistence';

const packageFirstPublishedAtMilliseconds = sql<Date>`date_trunc(
  'milliseconds', ${workshopPackages.firstPublishedAt}
)`.mapWith(workshopPackages.firstPublishedAt);

const packageAvailabilityUpdatedAtMilliseconds = sql<Date>`date_trunc(
  'milliseconds', ${workshopPackages.availabilityUpdatedAt}
)`.mapWith(workshopPackages.availabilityUpdatedAt);

const releasePublishedAtMilliseconds = sql<Date>`date_trunc(
  'milliseconds', ${workshopPackageReleases.publishedAt}
)`.mapWith(workshopPackageReleases.publishedAt);

const releaseAvailabilityUpdatedAtMilliseconds = sql<Date>`date_trunc(
  'milliseconds', ${workshopPackageReleases.availabilityUpdatedAt}
)`.mapWith(workshopPackageReleases.availabilityUpdatedAt);

const releaseYankedAtMilliseconds = sql<Date | null>`date_trunc(
  'milliseconds', ${workshopPackageReleases.yankedAt}
)`.mapWith(workshopPackageReleases.yankedAt);

function releaseCursorCondition(cursor: Readonly<{
  publishedAt: string;
  releaseId: string;
}> | null): SQL | undefined {
  if (!cursor) return undefined;
  const publishedAt = new Date(cursor.publishedAt);
  return or(
    lt(releasePublishedAtMilliseconds, publishedAt),
    and(
      eq(releasePublishedAtMilliseconds, publishedAt),
      lt(workshopPackageReleases.releaseId, cursor.releaseId),
    ),
  );
}

async function readPackageReleases(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  query: Parameters<
    WorkshopPackageReleaseReadPersistence<WorkshopDatabaseTransaction>[
      'readPackageReleases'
    ]
  >[2],
) {
  const [packageRow] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerPublisherId: workshopPackages.publisherId,
    firstPublishedAt: packageFirstPublishedAtMilliseconds,
    deletedAt: workshopPackages.deletedAt,
    availabilityRevision: workshopPackages.availabilityRevision,
    availabilityUpdatedAt: packageAvailabilityUpdatedAtMilliseconds,
  }).from(workshopPackages).innerJoin(
    workshopPackageReleases,
    eq(
      workshopPackageReleases.packageRecordId,
      workshopPackages.packageRecordId,
    ),
  ).where(and(
    eq(workshopPackages.packageRecordId, packageRecordId),
    isNotNull(workshopPackages.firstPublishedAt),
    isNotNull(workshopPackages.packageId),
  )).limit(1);
  if (
    packageRow === undefined
    || packageRow.packageId === null
    || packageRow.firstPublishedAt === null
  ) {
    return null;
  }

  const releaseRows = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    version: workshopPackageReleases.version,
    publishedAt: releasePublishedAtMilliseconds,
    yankedAt: releaseYankedAtMilliseconds,
    availabilityRevision: workshopPackageReleases.availabilityRevision,
    availabilityUpdatedAt: releaseAvailabilityUpdatedAtMilliseconds,
  }).from(workshopPackageReleases).where(and(
    eq(workshopPackageReleases.packageRecordId, packageRecordId),
    releaseCursorCondition(query.cursor),
  )).orderBy(
    desc(releasePublishedAtMilliseconds),
    desc(workshopPackageReleases.releaseId),
  ).limit(query.limit + 1);

  const packageSummary = workshopPackageReleaseGovernancePackageSchemaV1.parse({
    packageRecordId: packageRow.packageRecordId,
    packageId: packageRow.packageId,
    packageType: packageRow.packageType,
    ownerPublisherId: packageRow.ownerPublisherId,
    firstPublishedAt: packageRow.firstPublishedAt.toISOString(),
    availability: packageRow.deletedAt === null ? 'available' : 'withdrawn',
    availabilityRevision: packageRow.availabilityRevision,
    availabilityUpdatedAt: packageRow.availabilityUpdatedAt.toISOString(),
  });
  const page = releaseRows.slice(0, query.limit).map((row) => (
    workshopPackageReleaseGovernanceItemSchemaV1.parse({
      releaseId: row.releaseId,
      version: row.version,
      publishedAt: row.publishedAt.toISOString(),
      availability: row.yankedAt === null ? 'available' : 'yanked',
      availabilityRevision: row.availabilityRevision,
      availabilityUpdatedAt: row.availabilityUpdatedAt.toISOString(),
      yankedAt: row.yankedAt?.toISOString() ?? null,
    })
  ));
  const last = releaseRows.length > query.limit ? page.at(-1) : undefined;

  return workshopPackageReleaseGovernanceReadModelSchemaV1.parse({
    package: packageSummary,
    items: page,
    nextCursor: last
      ? { publishedAt: last.publishedAt, releaseId: last.releaseId }
      : null,
  });
}

export function createDrizzleWorkshopPackageReleaseReadPersistence():
WorkshopPackageReleaseReadPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({ readPackageReleases });
}
