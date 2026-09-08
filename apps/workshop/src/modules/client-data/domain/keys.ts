type ReviewQueueIdentity = Readonly<{
  data: Readonly<{
    packageType: 'all' | 'dlc' | 'mod';
    cursor: Readonly<{
      submittedAt: string;
      submissionId: string;
    }> | null;
    limit: number;
  }>;
}>;

type ReviewPublicationOperationsIdentity = Readonly<{
  packageType: 'all' | 'dlc' | 'mod';
  cursor: Readonly<{ updatedAt: string; releasePublicationId: string }> | null;
  limit: number;
}>;

type ReviewSectionIdentity =
  | Readonly<{
      kind: 'relations' | 'entries' | 'styles' | 'assets' | 'validation' | 'feedback' | 'opening-presets';
      offset: number;
    }>
  | Readonly<{ kind: 'package' }>
  | Readonly<{ kind: 'entry'; entryId: string }>
  | Readonly<{ kind: 'opening-preset'; entryId: string }>
  | Readonly<{ kind: 'readme' }>
  | Readonly<{ kind: 'style'; path: string }>;

type PublisherListIdentity = Readonly<{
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

function historySegments(query: HistoryIdentity) {
  return [
    query.cursor?.occurredAt ?? null,
    query.cursor?.eventId ?? null,
    query.limit,
  ] as const;
}

/**
 * SWR keys describe resource identity only. Authentication state is isolated by
 * the provider cache scope and must never be added to these tuples.
 */
export const workshopDataKeys = Object.freeze({
  registryDownloadCounts: (packageIds: readonly string[]) => (
    ['workshop-data', 'registry', 'download-counts', ...packageIds] as const
  ),
  registryPackageDownloadCount: (packageId: string) => (
    ['workshop-data', 'registry', 'package-download-count', packageId] as const
  ),
  authoringDashboard: () => (
    ['workshop-data', 'authoring', 'dashboard'] as const
  ),
  reviewQueue: (query: ReviewQueueIdentity) => (
    [
      'workshop-data',
      'review',
      'queue',
      query.data.packageType,
      query.data.cursor?.submittedAt ?? null,
      query.data.cursor?.submissionId ?? null,
      query.data.limit,
    ] as const
  ),
  reviewSubmission: (submissionId: string) => (
    ['workshop-data', 'review', 'submission', submissionId] as const
  ),
  reviewSubmissionDiff: (submissionId: string) => (
    ['workshop-data', 'review', 'submission-diff', submissionId] as const
  ),
  reviewSubmissionSection: (
    submissionId: string,
    section: ReviewSectionIdentity,
  ) => (
    [
      'workshop-data',
      'review',
      'submission-section',
      submissionId,
      section.kind,
      'offset' in section ? section.offset : null,
      'entryId' in section ? section.entryId : null,
      'path' in section ? section.path : null,
    ] as const
  ),
  reviewSubmissionEntry: (submissionId: string, entryId: string) => (
    ['workshop-data', 'review', 'submission-entry', submissionId, entryId] as const
  ),
  reviewPublication: (releasePublicationId: string) => (
    ['workshop-data', 'review', 'publication', releasePublicationId] as const
  ),
  reviewPublicationOperations: (query: ReviewPublicationOperationsIdentity) => (
    [
      'workshop-data',
      'review',
      'publication-operations',
      query.packageType,
      query.cursor?.updatedAt ?? null,
      query.cursor?.releasePublicationId ?? null,
      query.limit,
    ] as const
  ),
  administrationPublishers: (query: PublisherListIdentity) => (
    [
      'workshop-data',
      'administration',
      'publishers',
      query.status,
      query.role,
      query.cursor,
      query.limit,
    ] as const
  ),
  administrationPublisherDetail: (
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
  administrationPackages: (query: PackageGovernanceIdentity) => (
    [
      'workshop-data',
      'administration',
      'packages',
      query.packageType,
      query.deletion,
      query.cursor?.firstPublishedAt ?? null,
      query.cursor?.packageId ?? null,
      query.limit,
    ] as const
  ),
  administrationPackageReleases: (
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
  administrationCardManifest: (coreVersion: string | undefined) => (
    [
      'workshop-data',
      'administration',
      'card-manifest',
      coreVersion ?? null,
    ] as const
  ),
  administrationUploadCleanup: (query: UploadCleanupIdentity) => (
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
  administrationPrivateObjectCleanup: (query: PrivateObjectCleanupIdentity) => (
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
  administrationPublicationCleanup: (query: PublicationCleanupIdentity) => (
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
  validationRun: (draftId: string, validationRunId: string) => (
    [
      'workshop-data',
      'authoring',
      'validation-run',
      draftId,
      validationRunId,
    ] as const
  ),
  validationFindings: (
    draftId: string,
    validationRunId: string,
    offset: number,
  ) => (
    [
      'workshop-data',
      'authoring',
      'validation-findings',
      draftId,
      validationRunId,
      offset,
    ] as const
  ),
  draftDiff: (draftId: string, revision: number) => (
    ['workshop-data', 'authoring', 'draft-diff', draftId, revision] as const
  ),
  draftRelations: (draftId: string, revision: number) => (
    ['workshop-data', 'authoring', 'draft-relations', draftId, revision] as const
  ),
  draftResolutionPreview: (draftId: string, revision: number) => (
    [
      'workshop-data',
      'authoring',
      'resolution-preview',
      draftId,
      revision,
    ] as const
  ),
  registryTargetSearch: (query: string) => (
    ['workshop-data', 'registry', 'target-search', query] as const
  ),
});

/**
 * Successful command handlers revalidate only these exact resources. Keeping
 * the operation-to-key relationship beside the key factory makes the matrix
 * explicit without turning SWR into a mutation or optimistic-state owner.
 */
export const workshopDataInvalidations = Object.freeze({
  authoringPackageChanged: () => (
    [workshopDataKeys.authoringDashboard()] as const
  ),
  reviewDecisionChanged: (submissionId: string) => (
    [workshopDataKeys.reviewSubmission(submissionId)] as const
  ),
  reviewPublicationRetried: (releasePublicationId: string) => (
    [
      workshopDataKeys.reviewPublication(releasePublicationId),
      ...(['all', 'dlc', 'mod'] as const).map((packageType) => (
        workshopDataKeys.reviewPublicationOperations({
          packageType,
          cursor: null,
          limit: 20,
        })
      )),
    ] as const
  ),
  administrationPublisherChanged: (
    ...input: Parameters<typeof workshopDataKeys.administrationPublisherDetail>
  ) => (
    [workshopDataKeys.administrationPublisherDetail(...input)] as const
  ),
  administrationPackageChanged: (
    query: Parameters<typeof workshopDataKeys.administrationPackages>[0],
  ) => (
    [workshopDataKeys.administrationPackages(query)] as const
  ),
  administrationPackageReleaseChanged: (
    ...input: Parameters<
      typeof workshopDataKeys.administrationPackageReleases
    >
  ) => (
    [workshopDataKeys.administrationPackageReleases(...input)] as const
  ),
  administrationUploadCleanupChanged: (
    query: Parameters<typeof workshopDataKeys.administrationUploadCleanup>[0],
  ) => ([workshopDataKeys.administrationUploadCleanup(query)] as const),
  administrationPrivateObjectCleanupChanged: (
    query: Parameters<typeof workshopDataKeys.administrationPrivateObjectCleanup>[0],
  ) => ([workshopDataKeys.administrationPrivateObjectCleanup(query)] as const),
  administrationPublicationCleanupChanged: (
    query: Parameters<typeof workshopDataKeys.administrationPublicationCleanup>[0],
  ) => ([workshopDataKeys.administrationPublicationCleanup(query)] as const),
});
