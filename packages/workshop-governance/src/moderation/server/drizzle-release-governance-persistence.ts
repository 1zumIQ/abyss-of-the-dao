import 'server-only';

import semver from 'semver';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS } from '@daoyuan/domain/entry-content/facts';
import {
  workshopPackageReleaseGovernanceItemSchemaV1,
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

const ownerProfile = alias(workshopPublisherProfiles, 'release_governance_owner');
const unlistedByProfile = alias(workshopPublisherProfiles, 'release_governance_unlisted_by');
const withdrawnByProfile = alias(workshopPublisherProfiles, 'release_governance_withdrawn_by');

/** An account a version page names, or null when the joined profile is absent. */
function publisherReference(profile: Readonly<{
  publisherId: string | null;
  displayName: string | null;
  username: string | null;
}>) {
  return profile.publisherId === null
    ? null
    : {
      publisherId: profile.publisherId,
      displayName: profile.displayName,
      username: profile.username,
    };
}

/**
 * The work's most recently published release, which names it, with the number of releases the
 * work has. The window counts every release before the limit keeps the latest.
 */
function latestReleaseOfPackage(transaction: WorkshopDatabaseTransaction) {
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

/**
 * The character and Worldbook entries the work's highest available release by SemVer adds, the
 * release the Wiki entries tab lists; zero while every release is withdrawn. A replacement
 * patches another entry in place and has no Wiki document of its own.
 */
const readWikiEntryCount = Effect.fn('governance.read-wiki-entry-count')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
): Effect.fn.Return<number, unknown> {
  const releases = yield* awaitPort(transaction.select({
    version: workshopPackageReleases.version,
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
  )).groupBy(workshopPackageReleases.releaseId));
  let highest: (typeof releases)[number] | undefined;
  for (const release of releases) {
    if (highest === undefined || semver.gt(release.version, highest.version)) highest = release;
  }
  return highest?.entryCount ?? 0;
});

/** The work a work page heads with, or null when the published package does not exist. */
const readPackage = Effect.fn('governance.read-package')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
) {
  const latestRelease = latestReleaseOfPackage(transaction);
  const [packageRow] = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    title: latestRelease.displayName,
    latestVersion: latestRelease.version,
    releaseCount: latestRelease.releaseCount,
    ownerPublisherId: ownerProfile.publisherId,
    ownerDisplayName: ownerProfile.lastKnownDisplayName,
    ownerUsername: ownerProfile.lastKnownUsername,
    firstPublishedAt: packageFirstPublishedAtMilliseconds,
    deletedAt: workshopPackages.deletedAt,
    unlistedByPublisherId: unlistedByProfile.publisherId,
    unlistedByDisplayName: unlistedByProfile.lastKnownDisplayName,
    unlistedByUsername: unlistedByProfile.lastKnownUsername,
    availabilityRevision: workshopPackages.availabilityRevision,
    availabilityUpdatedAt: packageAvailabilityUpdatedAtMilliseconds,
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
      isNotNull(workshopPackages.packageId),
    )).limit(1));
  if (
    packageRow === undefined
    || packageRow.packageId === null
    || packageRow.firstPublishedAt === null
  ) {
    return null;
  }

  return workshopPackageReleaseGovernancePackageSchemaV1.parse({
    packageRecordId: packageRow.packageRecordId,
    packageId: packageRow.packageId,
    packageType: packageRow.packageType,
    title: packageRow.title,
    publisher: publisherReference({
      publisherId: packageRow.ownerPublisherId,
      displayName: packageRow.ownerDisplayName,
      username: packageRow.ownerUsername,
    }),
    firstPublishedAt: packageRow.firstPublishedAt.toISOString(),
    latestVersion: packageRow.latestVersion,
    releaseCount: packageRow.releaseCount,
    wikiEntryCount: yield* readWikiEntryCount(transaction, packageRecordId),
    availability: packageRow.deletedAt === null ? 'available' : 'withdrawn',
    availabilityRevision: packageRow.availabilityRevision,
    availabilityUpdatedAt: packageRow.availabilityUpdatedAt.toISOString(),
    unlistedBy: publisherReference({
      publisherId: packageRow.unlistedByPublisherId,
      displayName: packageRow.unlistedByDisplayName,
      username: packageRow.unlistedByUsername,
    }),
  });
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
  const packageSummary = yield* readPackage(transaction, packageRecordId);
  if (packageSummary === null) return null;

  const releaseRows = yield* awaitPort(transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    version: workshopPackageReleases.version,
    publishedAt: releasePublishedAtMilliseconds,
    yankedAt: workshopPackageReleases.yankedAt,
    withdrawnByPublisherId: withdrawnByProfile.publisherId,
    withdrawnByDisplayName: withdrawnByProfile.lastKnownDisplayName,
    withdrawnByUsername: withdrawnByProfile.lastKnownUsername,
    availabilityRevision: workshopPackageReleases.availabilityRevision,
    availabilityUpdatedAt: releaseAvailabilityUpdatedAtMilliseconds,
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

  const page = releaseRows.slice(0, query.limit).map((row) => (
    workshopPackageReleaseGovernanceItemSchemaV1.parse({
      releaseId: row.releaseId,
      version: row.version,
      publishedAt: row.publishedAt.toISOString(),
      availability: row.yankedAt === null ? 'available' : 'yanked',
      availabilityRevision: row.availabilityRevision,
      availabilityUpdatedAt: row.availabilityUpdatedAt.toISOString(),
      withdrawnBy: publisherReference({
        publisherId: row.withdrawnByPublisherId,
        displayName: row.withdrawnByDisplayName,
        username: row.withdrawnByUsername,
      }),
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
});

export function createDrizzleWorkshopPackageReleaseReadPersistence():
WorkshopPackageReleaseReadPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    findPackageRecordId: promiseFunction(findPackageRecordId),
    readPackage: promiseFunction(readPackage),
    readPackageReleases: promiseFunction(readPackageReleases),
  });
}
