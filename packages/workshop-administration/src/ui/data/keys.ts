import type {
  ListWorkshopPrivateObjectCleanupQueryV1,
  ListWorkshopPublicationCleanupQueryV1,
  ListWorkshopScriptReviewReportCleanupQueryV1,
  ListWorkshopUploadCleanupQueryV1,
} from '@daoyuan/workshop-administration/domain';
import type {
  ListWorkshopAdminHistoryQueryV1,
  ListWorkshopPublishersQueryV1,
} from '@daoyuan/workshop-governance/identity/domain';
import type {
  ListWorkshopPackageGovernanceQueryV1,
  ListWorkshopPackageReleaseGovernanceQueryV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import type { PublisherAdministrationDetailQueries } from './client';

function historySegments(query: ListWorkshopAdminHistoryQueryV1) {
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
  publishers: (query: ListWorkshopPublishersQueryV1) => (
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
    queries: PublisherAdministrationDetailQueries,
  ) => (
    [
      'workshop-data',
      'administration',
      'publisher',
      publisherId,
      ...historySegments(queries.punishments),
      queries.works.cursor?.lastPublishedAt ?? null,
      queries.works.cursor?.packageId ?? null,
      queries.works.limit,
      ...historySegments(queries.roles),
    ] as const
  ),
  packages: (query: ListWorkshopPackageGovernanceQueryV1) => (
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
    query: ListWorkshopPackageReleaseGovernanceQueryV1,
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
  uploadCleanup: (query: ListWorkshopUploadCleanupQueryV1) => (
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
  privateObjectCleanup: (query: ListWorkshopPrivateObjectCleanupQueryV1) => (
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
  publicationCleanup: (query: ListWorkshopPublicationCleanupQueryV1) => (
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
  scriptReviewReportCleanup: (query: ListWorkshopScriptReviewReportCleanupQueryV1) => (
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
