type PublisherListIdentity = Readonly<{
  search: string;
  status: string;
  role: string;
  cursor: string | null;
  limit: number;
}>;

type HistoryIdentity = Readonly<{
  cursor: Readonly<{ occurredAt: string; eventId: string }> | null;
  limit: number;
}>;

type PublisherReleaseIdentity = Readonly<{
  cursor: Readonly<{
    publishedAt: string;
    packageId: string;
    version: string;
  }> | null;
  limit: number;
}>;

type PackageGovernanceIdentity = Readonly<{
  search: string;
  packageType: string;
  deletion: string;
  cursor: Readonly<{ firstPublishedAt: string; packageId: string }> | null;
  limit: number;
}>;

type PackageReleaseIdentity = Readonly<{
  cursor: Readonly<{ publishedAt: string; releaseId: string }> | null;
  limit: number;
}>;

type UploadCleanupIdentity = Readonly<{
  cursor: Readonly<{ plannedAt: string; uploadIntentId: string }> | null;
  limit: number;
}>;

type PrivateObjectCleanupIdentity = Readonly<{
  cursor: Readonly<{ plannedAt: string; privateObjectId: string }> | null;
  limit: number;
}>;

type PublicationCleanupIdentity = Readonly<{
  cursor: Readonly<{ plannedAt: string; cleanupBatchId: string }> | null;
  limit: number;
}>;

type ScriptReviewReportCleanupIdentity = Readonly<{
  cursor: Readonly<{ plannedAt: string; packageRecordId: string }> | null;
  limit: number;
}>;

function historySegments(query: HistoryIdentity) {
  return [
    query.cursor?.occurredAt ?? null,
    query.cursor?.eventId ?? null,
    query.limit,
  ] as const;
}

/**
 * Administration SWR keys describe resource identity only. Authentication
 * state is isolated by the Workshop data provider's cache scope and must
 * never be added to these tuples.
 */
export const administrationDataKeys = Object.freeze({
  navigation: () => ['workshop-data', 'administration', 'navigation'] as const,
  publishers: (query: PublisherListIdentity) => (
    [
      'workshop-data',
      'administration',
      'publishers',
      query.search,
      query.status,
      query.role,
      query.cursor,
      query.limit,
    ] as const
  ),
  publisherDetail: (
    publisherId: string,
    queries: Readonly<{
      punishments: HistoryIdentity;
      releases: PublisherReleaseIdentity;
      roles: HistoryIdentity;
    }>,
  ) => (
    [
      'workshop-data',
      'administration',
      'publisher',
      publisherId,
      ...historySegments(queries.punishments),
      queries.releases.cursor?.publishedAt ?? null,
      queries.releases.cursor?.packageId ?? null,
      queries.releases.cursor?.version ?? null,
      queries.releases.limit,
      ...historySegments(queries.roles),
    ] as const
  ),
  packages: (query: PackageGovernanceIdentity) => (
    [
      'workshop-data',
      'administration',
      'packages',
      query.search,
      query.packageType,
      query.deletion,
      query.cursor?.firstPublishedAt ?? null,
      query.cursor?.packageId ?? null,
      query.limit,
    ] as const
  ),
  packageReleases: (
    packageRecordId: string,
    query: PackageReleaseIdentity,
  ) => (
    [
      'workshop-data',
      'administration',
      'package-releases',
      packageRecordId,
      query.cursor?.publishedAt ?? null,
      query.cursor?.releaseId ?? null,
      query.limit,
    ] as const
  ),
  cardManifest: (coreVersion: string | undefined) => (
    [
      'workshop-data',
      'administration',
      'card-manifest',
      coreVersion ?? null,
    ] as const
  ),
  uploadCleanup: (query: UploadCleanupIdentity) => (
    [
      'workshop-data',
      'administration',
      'cleanup',
      'uploads',
      query.cursor?.plannedAt ?? null,
      query.cursor?.uploadIntentId ?? null,
      query.limit,
    ] as const
  ),
  privateObjectCleanup: (query: PrivateObjectCleanupIdentity) => (
    [
      'workshop-data',
      'administration',
      'cleanup',
      'private-objects',
      query.cursor?.plannedAt ?? null,
      query.cursor?.privateObjectId ?? null,
      query.limit,
    ] as const
  ),
  publicationCleanup: (query: PublicationCleanupIdentity) => (
    [
      'workshop-data',
      'administration',
      'cleanup',
      'publications',
      query.cursor?.plannedAt ?? null,
      query.cursor?.cleanupBatchId ?? null,
      query.limit,
    ] as const
  ),
  scriptReviewReportCleanup: (query: ScriptReviewReportCleanupIdentity) => (
    [
      'workshop-data',
      'administration',
      'cleanup',
      'script-review-reports',
      query.cursor?.plannedAt ?? null,
      query.cursor?.packageRecordId ?? null,
      query.limit,
    ] as const
  ),
});

/**
 * Successful Administration command handlers revalidate only these exact
 * resources, keeping each operation's invalidations beside its keys.
 */
export const administrationDataInvalidations = Object.freeze({
  publisherChanged: (
    ...input: Parameters<typeof administrationDataKeys.publisherDetail>
  ) => (
    [administrationDataKeys.publisherDetail(...input)] as const
  ),
  packageChanged: (
    query: Parameters<typeof administrationDataKeys.packages>[0],
  ) => (
    [administrationDataKeys.packages(query)] as const
  ),
  packageReleaseChanged: (
    ...input: Parameters<
      typeof administrationDataKeys.packageReleases
    >
  ) => (
    [administrationDataKeys.packageReleases(...input)] as const
  ),
  uploadCleanupChanged: (
    query: Parameters<typeof administrationDataKeys.uploadCleanup>[0],
  ) => ([administrationDataKeys.uploadCleanup(query)] as const),
  privateObjectCleanupChanged: (
    query: Parameters<typeof administrationDataKeys.privateObjectCleanup>[0],
  ) => ([administrationDataKeys.privateObjectCleanup(query)] as const),
  publicationCleanupChanged: (
    query: Parameters<typeof administrationDataKeys.publicationCleanup>[0],
  ) => ([administrationDataKeys.publicationCleanup(query)] as const),
  scriptReviewReportCleanupChanged: (
    query: Parameters<typeof administrationDataKeys.scriptReviewReportCleanup>[0],
  ) => ([administrationDataKeys.scriptReviewReportCleanup(query)] as const),
});
