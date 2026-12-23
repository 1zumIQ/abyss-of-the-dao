import 'server-only';

import {
  releaseVersionOrder,
  timestampMilliseconds,
  type WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import { WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS } from '@daoyuan/domain/entry-content/facts';
import {
  type WorkshopPackageReleaseGovernanceCursorV1,
  workshopPackageReleaseGovernancePackageSchemaV1,
  workshopPackageReleaseGovernanceReadModelSchemaV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  workshopPackageReleaseEntries,
  workshopPackageReleases,
  workshopPackages,
  workshopPublisherProfiles,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import * as Effect from 'effect/Effect';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

import { latestReleaseOfPackage } from '@daoyuan/workshop-governance/identity/server/latest-release';
import { publisherReferenceColumns } from '@daoyuan/workshop-governance/identity/server/publisher-reference';

import { firstPublishedAtMilliseconds } from './drizzle-governance-persistence';
import type { WorkshopPackageReleaseReadPersistence } from './persistence';

const releasePublishedAtMilliseconds = timestampMilliseconds(workshopPackageReleases.publishedAt);

const ownerProfile = alias(workshopPublisherProfiles, 'release_governance_owner');
const unlistedByProfile = alias(workshopPublisherProfiles, 'release_governance_unlisted_by');
const withdrawnByProfile = alias(workshopPublisherProfiles, 'release_governance_withdrawn_by');

function releaseCursorCondition(cursor: WorkshopPackageReleaseGovernanceCursorV1 | null): SQL | undefined {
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

/**
 * The character and Worldbook entries the work's highest available release by SemVer adds, the
 * release the Wiki entries tab lists; zero while every release is withdrawn. A replacement
 * patches another entry in place and has no Wiki document of its own.
 */
const readWikiEntryCount = Effect.fn('governance.read-wiki-entry-count')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
): Effect.fn.Return<number, unknown> {
  const [highest] = yield* awaitPort(transaction.select({
    entryCount: sql<number>`(count(${workshopPackageReleaseEntries.entryId}))::integer`,
  }).from(workshopPackageReleases).leftJoin(
    workshopPackageReleaseEntries,
    and(
      eq(workshopPackageReleaseEntries.releaseId, workshopPackageReleases.releaseId),
      inArray(workshopPackageReleaseEntries.kind, WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS),
      eq(workshopPackageReleaseEntries.operation, 'add'),
    ),
  ).where(and(
    eq(workshopPackageReleases.packageRecordId, packageRecordId),
    isNull(workshopPackageReleases.yankedAt),
  )).groupBy(workshopPackageReleases.releaseId)
    .orderBy(desc(releaseVersionOrder(workshopPackageReleases.version)))
    .limit(1));
  return highest?.entryCount ?? 0;
});

/** The work a work page heads with as stored, or null when the published package does not exist. */
const selectPackage = Effect.fn('governance.select-package')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
) {
  const latestRelease = latestReleaseOfPackage(transaction);
  const [row] = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    title: latestRelease.displayName,
    latestVersion: latestRelease.version,
    releaseCount: latestRelease.releaseCount,
    publisher: publisherReferenceColumns(ownerProfile),
    firstPublishedAt: firstPublishedAtMilliseconds,
    deletedAt: workshopPackages.deletedAt,
    unlistedBy: publisherReferenceColumns(unlistedByProfile),
    availabilityRevision: workshopPackages.availabilityRevision,
    availabilityUpdatedAt: workshopPackages.availabilityUpdatedAt,
  }).from(workshopPackages)
    .innerJoinLateral(latestRelease, sql`true`)
    .leftJoin(ownerProfile, eq(ownerProfile.profileId, workshopPackages.ownerProfileId))
    .leftJoin(
      unlistedByProfile,
      eq(unlistedByProfile.profileId, workshopPackages.deletedByProfileId),
    )
    .where(and(
      eq(workshopPackages.packageRecordId, packageRecordId),
      isNotNull(workshopPackages.firstPublishedAt),
    )).limit(1));
  if (!row) return null;
  return {
    ...row,
    firstPublishedAt: row.firstPublishedAt.toISOString(),
    wikiEntryCount: yield* readWikiEntryCount(transaction, packageRecordId),
    availability: row.deletedAt === null ? 'available' : 'withdrawn',
    availabilityUpdatedAt: row.availabilityUpdatedAt.toISOString(),
  };
});

const readPackage = Effect.fn('governance.read-package')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
) {
  const row = yield* selectPackage(transaction, packageRecordId);
  // The one validation of this read model; the service sends it as is.
  return row === null ? null : workshopPackageReleaseGovernancePackageSchemaV1.parse(row);
});

/** The record ID of the published work with this package ID, or null when none is published. */
const findPackageRecordId = Effect.fn('governance.find-package-record-id')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageId: string,
): Effect.fn.Return<string | null, unknown> {
  const [row] = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
  }).from(workshopPackages).where(and(
    eq(workshopPackages.packageId, packageId),
    isNotNull(workshopPackages.firstPublishedAt),
  )).limit(1));
  return row?.packageRecordId ?? null;
});

const readPackageReleases = Effect.fn('governance.read-package-releases')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  query: Parameters<
    WorkshopPackageReleaseReadPersistence<WorkshopDatabaseTransaction>[
      'readPackageReleases'
    ]
  >[2],
) {
  const packageSummary = yield* selectPackage(transaction, packageRecordId);
  if (packageSummary === null) return null;

  const releaseRows = yield* awaitPort(transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    version: workshopPackageReleases.version,
    publishedAt: releasePublishedAtMilliseconds,
    yankedAt: workshopPackageReleases.yankedAt,
    withdrawnBy: publisherReferenceColumns(withdrawnByProfile),
    availabilityRevision: workshopPackageReleases.availabilityRevision,
    availabilityUpdatedAt: workshopPackageReleases.availabilityUpdatedAt,
  }).from(workshopPackageReleases).leftJoin(
    withdrawnByProfile,
    eq(withdrawnByProfile.profileId, workshopPackageReleases.yankedByProfileId),
  ).where(and(
    eq(workshopPackageReleases.packageRecordId, packageRecordId),
    releaseCursorCondition(query.cursor),
  )).orderBy(
    desc(releasePublishedAtMilliseconds),
    desc(workshopPackageReleases.releaseId),
  ).limit(query.limit + 1));

  const page = releaseRows.slice(0, query.limit).map((row) => ({
    ...row,
    publishedAt: row.publishedAt.toISOString(),
    availability: row.yankedAt === null ? 'available' : 'yanked',
    availabilityUpdatedAt: row.availabilityUpdatedAt.toISOString(),
  }));
  const last = releaseRows.length > query.limit ? page.at(-1) : undefined;

  // The one validation of this read model; the service and route send it as is.
  return workshopPackageReleaseGovernanceReadModelSchemaV1.parse({
    package: packageSummary,
    items: page,
    nextCursor: last
      ? { publishedAt: last.publishedAt, releaseId: last.releaseId }
      : null,
  });
});

export function createDrizzleWorkshopPackageReleaseReadPersistence():
WorkshopPackageReleaseReadPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    findPackageRecordId: promiseFunction(findPackageRecordId),
    readPackage: promiseFunction(readPackage),
    readPackageReleases: promiseFunction(readPackageReleases),
  });
}
