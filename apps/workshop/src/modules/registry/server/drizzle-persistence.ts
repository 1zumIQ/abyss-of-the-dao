import 'server-only';

import type { WorkshopDatabaseTransaction } from '@/platform/database/server';
import {
  workshopPackageReleaseAssetLineage,
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleaseEntries,
  workshopPackageReleaseRelations,
  workshopPackageReleases,
  workshopPackages,
  workshopPublicationBuilds,
  workshopPublisherProfiles,
  workshopReleasePublicationObjects,
  workshopReleasePublications,
} from '@/platform/database/schema';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  lt,
  notExists,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type {
  WorkshopRegistryArtifactRead,
  WorkshopRegistryExactReleaseRead,
  WorkshopRegistryListReadInput,
  WorkshopRegistryPackageReleaseSummaryRead,
  WorkshopRegistryPersistence,
  WorkshopRegistryPublisherRead,
  WorkshopRegistryReleaseSummaryRead,
  WorkshopRegistryTargetDependencyNodeRead,
  WorkshopRegistryTargetPackageRead,
  WorkshopRegistryTargetSearchReadInput,
  WorkshopRegistryVisiblePackageRead,
} from './persistence';

const publishedAtIso = (column: SQLWrapper) => sql<string>`
  to_char(
    ${column} at time zone 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
  )
`;

function literalIlikePattern(value: string): string {
  return `%${value
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_')}%`;
}

function literalIlike(expression: SQL, value: string): SQL {
  return sql`${expression} ilike ${literalIlikePattern(value)} escape ${'\\'}`;
}

function projectPublisher(row: Readonly<{
  type: 'dlc' | 'mod';
  publisherId: string | null;
  currentDisplayName: string | null;
}>): WorkshopRegistryPublisherRead | null {
  if (row.type === 'dlc') return null;
  return {
    publisherId: row.publisherId ?? '',
    currentDisplayName: row.currentDisplayName ?? '',
  };
}

function rankedTargetReleases(transaction: WorkshopDatabaseTransaction) {
  return transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
    displayName: workshopPackageReleases.displayName,
    summary: workshopPackageReleases.summary,
    publishedAt: workshopPackageReleases.publishedAt,
    semverRank: sql<number>`row_number() over (
      partition by ${workshopPackageReleases.packageRecordId}
      order by
        split_part(${workshopPackageReleases.version}, '.', 1)::numeric desc,
        split_part(${workshopPackageReleases.version}, '.', 2)::numeric desc,
        split_part(${workshopPackageReleases.version}, '.', 3)::numeric desc
    )`.as('registry_target_semver_rank'),
  }).from(workshopPackageReleases).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
  ).as('registry_target_ranked_releases');
}

async function listLatestReleases(
  transaction: WorkshopDatabaseTransaction,
  input: WorkshopRegistryListReadInput,
): Promise<readonly WorkshopRegistryPackageReleaseSummaryRead[]> {
  const newerRelease = alias(workshopPackageReleases, 'workshop_registry_newer_release');
  const hasNoNewerRelease = notExists(
    transaction.select({ releaseId: newerRelease.releaseId })
      .from(newerRelease)
      .where(and(
        eq(newerRelease.packageRecordId, workshopPackageReleases.packageRecordId),
        or(
          gt(newerRelease.publishedAt, workshopPackageReleases.publishedAt),
          and(
            eq(newerRelease.publishedAt, workshopPackageReleases.publishedAt),
            gt(newerRelease.releaseId, workshopPackageReleases.releaseId),
          ),
        ),
      )),
  );
  const conditions: SQL[] = [
    hasNoNewerRelease,
    isNull(workshopPackages.deletedAt),
    isNotNull(workshopPackages.firstPublishedAt),
  ];
  if (input.type !== 'all') conditions.push(eq(workshopPackages.type, input.type));
  if (input.publisherId !== null) {
    conditions.push(
      eq(workshopPackages.type, 'mod'),
      eq(workshopPackages.publisherId, input.publisherId),
    );
  }
  if (input.after !== null) {
    const afterPublishedAt = sql`${input.after.latestPublishedAt}::timestamptz`;
    const after = or(
      lt(workshopPackageReleases.publishedAt, afterPublishedAt),
      and(
        eq(workshopPackageReleases.publishedAt, afterPublishedAt),
        sql`${workshopPackages.packageId} > ${input.after.packageId}`,
      ),
    );
    if (after) conditions.push(after);
  }
  if (input.query !== null) {
    const search = or(
      literalIlike(sql`${workshopPackageReleases.displayName}`, input.query),
      literalIlike(sql`${workshopPackageReleases.summary}`, input.query),
      literalIlike(sql`${workshopPackages.packageId}`, input.query),
      literalIlike(sql`${workshopPublisherProfiles.lastKnownDisplayName}`, input.query),
    );
    if (search) conditions.push(search);
  }

  const statement = transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    packageId: workshopPackages.packageId,
    type: workshopPackages.type,
    version: workshopPackageReleases.version,
    displayName: workshopPackageReleases.displayName,
    summary: workshopPackageReleases.summary,
    publishedAt: publishedAtIso(workshopPackageReleases.publishedAt),
    publisherId: workshopPublisherProfiles.publisherId,
    currentDisplayName: workshopPublisherProfiles.lastKnownDisplayName,
  }).from(workshopPackageReleases).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
  ).leftJoin(
    workshopPublisherProfiles,
    eq(workshopPublisherProfiles.profileId, workshopPackages.ownerProfileId),
  ).where(and(...conditions)).orderBy(
    desc(workshopPackageReleases.publishedAt),
    asc(workshopPackages.packageId),
  ).limit(input.limit);
  const rows = await statement;

  return rows.map((row) => ({
    releaseId: row.releaseId,
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    type: row.type,
    version: row.version,
    displayName: row.displayName,
    summary: row.summary,
    publishedAt: row.publishedAt,
    publisher: projectPublisher(row),
  }));
}

async function readVisiblePackage(
  transaction: WorkshopDatabaseTransaction,
  packageId: string,
): Promise<WorkshopRegistryVisiblePackageRead | null> {
  const [row] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    type: workshopPackages.type,
    publisherId: workshopPublisherProfiles.publisherId,
    currentDisplayName: workshopPublisherProfiles.lastKnownDisplayName,
  }).from(workshopPackages).leftJoin(
    workshopPublisherProfiles,
    eq(workshopPublisherProfiles.profileId, workshopPackages.ownerProfileId),
  ).where(and(
    eq(workshopPackages.packageId, packageId),
    isNull(workshopPackages.deletedAt),
    isNotNull(workshopPackages.firstPublishedAt),
  )).limit(1);
  if (!row) return null;
  return { ...row, publisher: projectPublisher(row) };
}

async function readReleaseSummaries(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  limit: number,
): Promise<readonly WorkshopRegistryReleaseSummaryRead[]> {
  return transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
    displayName: workshopPackageReleases.displayName,
    summary: workshopPackageReleases.summary,
    publishedAt: publishedAtIso(workshopPackageReleases.publishedAt),
  }).from(workshopPackageReleases).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
  ).where(eq(
    workshopPackageReleases.packageRecordId,
    packageRecordId,
  )).orderBy(asc(workshopPackageReleases.releaseId)).limit(limit);
}

async function readExactRelease(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  version: string,
): Promise<WorkshopRegistryExactReleaseRead | null> {
  const [release] = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
    displayName: workshopPackageReleases.displayName,
    summary: workshopPackageReleases.summary,
    publishedAt: publishedAtIso(workshopPackageReleases.publishedAt),
    snapshotEnvelope: workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope,
    snapshotEnvelopeHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
    snapshotSourceSubmissionId:
      workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
    snapshotSourceContentHash:
      workshopPackageReleaseAuthoringSnapshots.sourceContentHash,
    releaseSubmissionId: workshopReleasePublications.submissionId,
    releasePublicationId: workshopPackageReleases.releasePublicationId,
    releaseContentHash: workshopPackageReleases.contentHash,
    releaseAuthoringSnapshotHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
    environment: workshopPackageReleases.environment,
    buildEnvelope: workshopPublicationBuilds.buildEnvelope,
    buildHash: workshopPublicationBuilds.buildHash,
    signingKeyId: workshopPackageReleases.signingKeyId,
    artifactStore: workshopReleasePublicationObjects.store,
    artifactStoreIdentity: workshopReleasePublicationObjects.storeIdentity,
    artifactPathname: workshopReleasePublicationObjects.pathname,
    artifactUrl: sql<string>`${workshopReleasePublicationObjects.url}`,
    artifactDownloadUrl: sql<string>`${workshopReleasePublicationObjects.downloadUrl}`,
    artifactSha256: sql<string>`${workshopReleasePublicationObjects.sha256}`,
    artifactByteLength: sql<number>`${workshopReleasePublicationObjects.byteLength}`,
    artifactContentType: sql<string>`${workshopReleasePublicationObjects.contentType}`,
  }).from(workshopPackageReleases).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
  ).innerJoin(
    workshopReleasePublications,
    eq(
      workshopReleasePublications.releasePublicationId,
      workshopPackageReleases.releasePublicationId,
    ),
  ).innerJoin(
    workshopPublicationBuilds,
    eq(workshopPublicationBuilds.buildId, workshopPackageReleases.buildId),
  ).innerJoin(
    workshopReleasePublicationObjects,
    eq(
      workshopReleasePublicationObjects.objectId,
      workshopPackageReleases.artifactObjectId,
    ),
  ).innerJoin(
    workshopPackageReleaseAuthoringSnapshots,
    eq(
      workshopPackageReleaseAuthoringSnapshots.releaseId,
      workshopPackageReleases.releaseId,
    ),
  ).where(and(
    eq(workshopPackageReleases.packageRecordId, packageRecordId),
    eq(workshopPackageReleases.version, version),
  )).limit(1);
  if (!release) return null;

  const relations = await transaction.select({
    relationKind: workshopPackageReleaseRelations.relationKind,
    targetId: workshopPackageReleaseRelations.targetId,
    versionRange: workshopPackageReleaseRelations.versionRange,
  }).from(workshopPackageReleaseRelations).where(eq(
    workshopPackageReleaseRelations.releaseId,
    release.releaseId,
  )).orderBy(
    asc(workshopPackageReleaseRelations.relationKind),
    asc(workshopPackageReleaseRelations.targetId),
  );
  const entries = await transaction.select({
    entryId: workshopPackageReleaseEntries.entryId,
    kind: workshopPackageReleaseEntries.kind,
    ordinal: workshopPackageReleaseEntries.ordinal,
    defaultEnabled: workshopPackageReleaseEntries.defaultEnabled,
  }).from(workshopPackageReleaseEntries).where(eq(
    workshopPackageReleaseEntries.releaseId,
    release.releaseId,
  )).orderBy(
    asc(workshopPackageReleaseEntries.orderGroup),
    asc(workshopPackageReleaseEntries.ordinal),
  );
  const assets = await transaction.select({
    assetId: workshopPackageReleaseAssetLineage.assetId,
    label: workshopPackageReleaseAssetLineage.label,
    virtualPath: workshopPackageReleaseAssetLineage.virtualPath,
    blobId: workshopPackageReleaseAssetLineage.blobId,
    sha256: workshopPackageReleaseAssetLineage.sha256,
    mimeType: workshopPackageReleaseAssetLineage.mimeType,
    width: workshopPackageReleaseAssetLineage.width,
    height: workshopPackageReleaseAssetLineage.height,
    byteLength: workshopPackageReleaseAssetLineage.byteLength,
    url: workshopPackageReleaseAssetLineage.url,
  }).from(workshopPackageReleaseAssetLineage).where(eq(
    workshopPackageReleaseAssetLineage.releaseId,
    release.releaseId,
  )).orderBy(asc(workshopPackageReleaseAssetLineage.assetId));

  return { release, relations, entries, assets };
}

async function readPublicPublisher(
  transaction: WorkshopDatabaseTransaction,
  publisherId: string,
): Promise<WorkshopRegistryPublisherRead | null> {
  const [row] = await transaction.selectDistinct({
    publisherId: workshopPublisherProfiles.publisherId,
    currentDisplayName: workshopPublisherProfiles.lastKnownDisplayName,
  }).from(workshopPublisherProfiles).innerJoin(
    workshopPackages,
    and(
      eq(workshopPackages.ownerProfileId, workshopPublisherProfiles.profileId),
      eq(workshopPackages.type, 'mod'),
      isNull(workshopPackages.deletedAt),
      isNotNull(workshopPackages.firstPublishedAt),
    ),
  ).innerJoin(
    workshopPackageReleases,
    eq(workshopPackageReleases.packageRecordId, workshopPackages.packageRecordId),
  ).where(eq(workshopPublisherProfiles.publisherId, publisherId)).limit(1);
  return row ?? null;
}

async function readAvailableTargetPackageIds(
  transaction: WorkshopDatabaseTransaction,
  packageIds: readonly string[],
): Promise<readonly string[]> {
  const uniquePackageIds = [...new Set(packageIds)].sort();
  if (uniquePackageIds.length === 0) return [];

  const rows = await transaction.select({
    packageId: workshopPackages.packageId,
  }).from(workshopPackages).where(and(
    inArray(workshopPackages.packageId, uniquePackageIds),
    isNull(workshopPackages.deletedAt),
    isNotNull(workshopPackages.firstPublishedAt),
  )).orderBy(asc(workshopPackages.packageId));

  return rows.flatMap(({ packageId }) => packageId === null ? [] : [packageId]);
}

async function searchTargetPackages(
  transaction: WorkshopDatabaseTransaction,
  input: WorkshopRegistryTargetSearchReadInput,
): Promise<readonly WorkshopRegistryTargetPackageRead[]> {
  const ranked = rankedTargetReleases(transaction);
  const conditions: SQL[] = [
    eq(ranked.semverRank, 1),
    isNull(workshopPackages.deletedAt),
    isNotNull(workshopPackages.firstPublishedAt),
  ];
  if (input.afterTargetId !== null) {
    conditions.push(gt(ranked.packageId, input.afterTargetId));
  }
  const search = or(
    literalIlike(sql`${ranked.displayName}`, input.query),
    literalIlike(sql`${ranked.summary}`, input.query),
    literalIlike(sql`${ranked.packageId}`, input.query),
    literalIlike(sql`${workshopPublisherProfiles.lastKnownDisplayName}`, input.query),
  );
  if (search) conditions.push(search);

  const candidates = await transaction.select({
    packageRecordId: ranked.packageRecordId,
    packageId: ranked.packageId,
    type: workshopPackages.type,
    publisherId: workshopPublisherProfiles.publisherId,
    currentDisplayName: workshopPublisherProfiles.lastKnownDisplayName,
  }).from(ranked).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, ranked.packageRecordId),
  ).leftJoin(
    workshopPublisherProfiles,
    eq(workshopPublisherProfiles.profileId, workshopPackages.ownerProfileId),
  ).where(and(...conditions)).orderBy(asc(ranked.packageId)).limit(input.limit);
  if (candidates.length === 0) return [];

  const packageRecordIds = candidates.map(({ packageRecordId }) => packageRecordId);
  const releases = await transaction.select({
    releaseId: ranked.releaseId,
    packageRecordId: ranked.packageRecordId,
    packageId: ranked.packageId,
    version: ranked.version,
    displayName: ranked.displayName,
    summary: ranked.summary,
    publishedAt: publishedAtIso(ranked.publishedAt),
    semverRank: ranked.semverRank,
  }).from(ranked).where(and(
    inArray(ranked.packageRecordId, packageRecordIds),
    lte(ranked.semverRank, input.versionLimit),
  )).orderBy(asc(ranked.packageRecordId), asc(ranked.semverRank));

  const releasesByPackage = new Map<string, WorkshopRegistryReleaseSummaryRead[]>();
  for (const release of releases) {
    const packageReleases = releasesByPackage.get(release.packageRecordId) ?? [];
    packageReleases.push({
      releaseId: release.releaseId,
      packageRecordId: release.packageRecordId,
      packageId: release.packageId,
      version: release.version,
      displayName: release.displayName,
      summary: release.summary,
      publishedAt: release.publishedAt,
    });
    releasesByPackage.set(release.packageRecordId, packageReleases);
  }

  return candidates.map((candidate) => ({
    packageRecordId: candidate.packageRecordId,
    packageId: candidate.packageId,
    type: candidate.type,
    publisher: projectPublisher(candidate),
    releases: releasesByPackage.get(candidate.packageRecordId) ?? [],
  }));
}

async function readLatestTargetDependencyNodes(
  transaction: WorkshopDatabaseTransaction,
  packageIds: readonly string[],
): Promise<readonly WorkshopRegistryTargetDependencyNodeRead[]> {
  if (packageIds.length === 0) return [];
  const ranked = rankedTargetReleases(transaction);
  const rows = await transaction.select({
    packageId: ranked.packageId,
    type: workshopPackages.type,
    version: ranked.version,
    relationKind: workshopPackageReleaseRelations.relationKind,
    targetId: workshopPackageReleaseRelations.targetId,
    versionRange: workshopPackageReleaseRelations.versionRange,
  }).from(ranked).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, ranked.packageRecordId),
  ).leftJoin(
    workshopPackageReleaseRelations,
    and(
      eq(workshopPackageReleaseRelations.releaseId, ranked.releaseId),
      eq(workshopPackageReleaseRelations.relationKind, 'dependency'),
    ),
  ).where(and(
    eq(ranked.semverRank, 1),
    inArray(ranked.packageId, [...packageIds]),
    isNull(workshopPackages.deletedAt),
    isNotNull(workshopPackages.firstPublishedAt),
  )).orderBy(
    asc(ranked.packageId),
    asc(workshopPackageReleaseRelations.targetId),
  );

  const nodes = new Map<string, WorkshopRegistryTargetDependencyNodeRead>();
  for (const row of rows) {
    const existing = nodes.get(row.packageId) ?? {
      packageId: row.packageId,
      type: row.type,
      version: row.version,
      dependencies: {},
    };
    if (
      existing.type !== row.type
      || existing.version !== row.version
    ) {
      throw new TypeError('Registry target dependency node identity is inconsistent');
    }
    if (
      row.relationKind === 'dependency'
      && row.targetId !== null
      && row.versionRange !== null
    ) {
      if (Object.hasOwn(existing.dependencies, row.targetId)) {
        throw new TypeError('Registry target dependency node contains duplicate edges');
      }
      nodes.set(row.packageId, {
        ...existing,
        dependencies: { ...existing.dependencies, [row.targetId]: row.versionRange },
      });
    } else {
      nodes.set(row.packageId, existing);
    }
  }

  return [...nodes.values()];
}

async function readArtifact(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  version: string,
): Promise<WorkshopRegistryArtifactRead | null> {
  const [row] = await transaction.select({
    packageRecordId: workshopPackageReleases.packageRecordId,
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
    buildEnvelope: workshopPublicationBuilds.buildEnvelope,
    buildHash: workshopPublicationBuilds.buildHash,
    signingKeyId: workshopPackageReleases.signingKeyId,
    store: workshopReleasePublicationObjects.store,
    storeIdentity: workshopReleasePublicationObjects.storeIdentity,
    pathname: workshopReleasePublicationObjects.pathname,
    url: sql<string>`${workshopReleasePublicationObjects.url}`,
    downloadUrl: sql<string>`${workshopReleasePublicationObjects.downloadUrl}`,
    sha256: sql<string>`${workshopReleasePublicationObjects.sha256}`,
    byteLength: sql<number>`${workshopReleasePublicationObjects.byteLength}`,
    contentType: sql<string>`${workshopReleasePublicationObjects.contentType}`,
  }).from(workshopPackageReleases).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
  ).innerJoin(
    workshopPublicationBuilds,
    eq(workshopPublicationBuilds.buildId, workshopPackageReleases.buildId),
  ).innerJoin(
    workshopReleasePublicationObjects,
    eq(
      workshopReleasePublicationObjects.objectId,
      workshopPackageReleases.artifactObjectId,
    ),
  ).where(and(
    eq(workshopPackageReleases.packageRecordId, packageRecordId),
    eq(workshopPackageReleases.version, version),
  )).limit(1);
  return row ?? null;
}

export function createDrizzleWorkshopRegistryPersistence(): WorkshopRegistryPersistence<
  WorkshopDatabaseTransaction
> {
  return Object.freeze({
    listLatestReleases,
    readVisiblePackage,
    readReleaseSummaries,
    readExactRelease,
    readPublicPublisher,
    readAvailableTargetPackageIds,
    searchTargetPackages,
    readLatestTargetDependencyNodes,
    readArtifact,
  });
}
