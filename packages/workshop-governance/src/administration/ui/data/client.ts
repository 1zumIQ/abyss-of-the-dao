'use client';
import {
  cardManifestAdministrationResponseCodec,
  workshopAdministrationNavigationResponseCodec,
  workshopPrivateObjectCleanupListResponseCodec,
  workshopPublicationCleanupListResponseCodec,
  workshopScriptReviewReportCleanupListResponseCodec,
  workshopUploadCleanupListResponseCodec,
  type CardManifestAdministrationViewV1,
  type ListWorkshopPrivateObjectCleanupQueryV1,
  type ListWorkshopPublicationCleanupQueryV1,
  type ListWorkshopScriptReviewReportCleanupQueryV1,
  type ListWorkshopUploadCleanupQueryV1,
  type WorkshopAdministrationNavigationViewV1,
  type WorkshopPrivateObjectCleanupReadModelV2,
  type WorkshopPublicationCleanupReadModelV2,
  type WorkshopScriptReviewReportCleanupReadModelV2,
  type WorkshopUploadCleanupReadModelV1,
} from '@daoyuan/workshop-governance/administration/domain';
import {
  requestWorkshopData,
} from '@daoyuan/workshop-client/data';
import {
  workshopPublisherDetailResponseSchemaV1,
  workshopPublisherListResponseSchemaV1,
  workshopPublisherPunishmentHistoryResponseSchemaV1,
  workshopPublisherReleaseHistoryResponseSchemaV1,
  workshopPublisherRoleHistoryResponseSchemaV1,
  type ListWorkshopAdminHistoryQueryV1,
  type ListWorkshopPublisherReleasesQueryV1,
  type ListWorkshopPublishersQueryV1,
  type WorkshopPublisherDetailReadModelV1,
  type WorkshopPublisherListReadModelV1,
  type WorkshopPublisherPunishmentHistoryReadModelV1,
  type WorkshopPublisherReleaseHistoryReadModelV1,
  type WorkshopPublisherRoleHistoryReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  workshopPackageGovernanceResponseCodec,
  workshopPackageReleaseGovernanceResponseCodec,
  type ListWorkshopPackageGovernanceQueryV1,
  type ListWorkshopPackageReleaseGovernanceQueryV1,
  type WorkshopPackageGovernanceReadModelV1,
  type WorkshopPackageReleaseGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';

export type PublisherAdministrationDetailQueries = Readonly<{
  punishments: ListWorkshopAdminHistoryQueryV1;
  releases: ListWorkshopPublisherReleasesQueryV1;
  roles: ListWorkshopAdminHistoryQueryV1;
}>;

export type PublisherAdministrationDetailData = Readonly<{
  publisher: WorkshopPublisherDetailReadModelV1;
  punishments: WorkshopPublisherPunishmentHistoryReadModelV1;
  releases: WorkshopPublisherReleaseHistoryReadModelV1;
  roleHistory: WorkshopPublisherRoleHistoryReadModelV1;
}>;

function withSearch(pathname: string, search: URLSearchParams): string {
  const value = search.toString();
  return value ? `${pathname}?${value}` : pathname;
}

function publisherListPath(query: ListWorkshopPublishersQueryV1): string {
  const search = new URLSearchParams();
  if (query.search) search.set('q', query.search);
  if (query.status !== 'all') search.set('status', query.status);
  if (query.role !== 'all') search.set('role', query.role);
  if (query.cursor) search.set('cursor', query.cursor);
  if (query.limit !== 50) search.set('limit', String(query.limit));
  return withSearch('/workshop/api/admin/publishers', search);
}

function historyPath(
  pathname: string,
  query: ListWorkshopAdminHistoryQueryV1,
): string {
  const search = new URLSearchParams();
  if (query.cursor) {
    search.set('cursorOccurredAt', query.cursor.occurredAt);
    search.set('cursorEventId', query.cursor.eventId);
  }
  if (query.limit !== 50) search.set('limit', String(query.limit));
  return withSearch(pathname, search);
}

function releaseHistoryPath(
  pathname: string,
  query: ListWorkshopPublisherReleasesQueryV1,
): string {
  const search = new URLSearchParams();
  if (query.cursor) {
    search.set('cursorPublishedAt', query.cursor.publishedAt);
    search.set('cursorPackageId', query.cursor.packageId);
    search.set('cursorVersion', query.cursor.version);
  }
  if (query.limit !== 50) search.set('limit', String(query.limit));
  return withSearch(pathname, search);
}

export async function getAdministrationPublishers(
  query: ListWorkshopPublishersQueryV1,
): Promise<WorkshopPublisherListReadModelV1> {
  return (await requestWorkshopData(
    publisherListPath(query),
    workshopPublisherListResponseSchemaV1,
  )).data;
}

export async function getAdministrationPublisherDetail(
  publisherId: string,
  queries: PublisherAdministrationDetailQueries,
): Promise<PublisherAdministrationDetailData> {
  const base = `/workshop/api/admin/publishers/${encodeURIComponent(publisherId)}`;
  const [publisher, punishments, releases, roleHistory] = await Promise.all([
    requestWorkshopData(base, workshopPublisherDetailResponseSchemaV1),
    requestWorkshopData(
      historyPath(`${base}/punishments`, queries.punishments),
      workshopPublisherPunishmentHistoryResponseSchemaV1,
    ),
    requestWorkshopData(
      releaseHistoryPath(`${base}/releases`, queries.releases),
      workshopPublisherReleaseHistoryResponseSchemaV1,
    ),
    requestWorkshopData(
      historyPath(
        `/workshop/api/admin/roles/${encodeURIComponent(publisherId)}`,
        queries.roles,
      ),
      workshopPublisherRoleHistoryResponseSchemaV1,
    ),
  ]);
  return {
    publisher: publisher.data,
    punishments: punishments.data,
    releases: releases.data,
    roleHistory: roleHistory.data,
  };
}

function packageGovernancePath(
  query: ListWorkshopPackageGovernanceQueryV1,
): string {
  const search = new URLSearchParams();
  if (query.search) search.set('q', query.search);
  if (query.packageType !== 'all') search.set('packageType', query.packageType);
  if (query.deletion !== 'all') search.set('deletion', query.deletion);
  if (query.cursor) {
    search.set('cursorFirstPublishedAt', query.cursor.firstPublishedAt);
    search.set('cursorPackageId', query.cursor.packageId);
  }
  if (query.limit !== 50) search.set('limit', String(query.limit));
  return withSearch('/workshop/api/admin/packages', search);
}

export async function getAdministrationPackages(
  query: ListWorkshopPackageGovernanceQueryV1,
): Promise<WorkshopPackageGovernanceReadModelV1> {
  const response = await requestWorkshopData(
    packageGovernancePath(query),
    workshopPackageGovernanceResponseCodec.decodedSchema,
  );
  return response.data;
}

function packageReleasePath(
  packageRecordId: string,
  query: ListWorkshopPackageReleaseGovernanceQueryV1,
): string {
  const search = new URLSearchParams();
  if (query.cursor) {
    search.set('cursorPublishedAt', query.cursor.publishedAt);
    search.set('cursorReleaseId', query.cursor.releaseId);
  }
  if (query.limit !== 50) search.set('limit', String(query.limit));
  return withSearch(
    `/workshop/api/admin/packages/${
      encodeURIComponent(packageRecordId)
    }/releases`,
    search,
  );
}

export async function getAdministrationPackageReleases(
  packageRecordId: string,
  query: ListWorkshopPackageReleaseGovernanceQueryV1,
): Promise<WorkshopPackageReleaseGovernanceReadModelV1> {
  return (await requestWorkshopData(
    packageReleasePath(packageRecordId, query),
    workshopPackageReleaseGovernanceResponseCodec.decodedSchema,
  )).data;
}

export async function getAdministrationCardManifest(
  coreVersion?: string,
): Promise<CardManifestAdministrationViewV1> {
  const search = new URLSearchParams();
  if (coreVersion) search.set('coreVersion', coreVersion);
  return (await requestWorkshopData(
    withSearch('/workshop/api/admin/card-manifests', search),
    cardManifestAdministrationResponseCodec.decodedSchema,
  )).data;
}

function uploadCleanupPath(query: ListWorkshopUploadCleanupQueryV1): string {
  const search = new URLSearchParams();
  if (query.cursor) {
    search.set('cursorPlannedAt', query.cursor.plannedAt);
    search.set('cursorUploadIntentId', query.cursor.uploadIntentId);
  }
  if (query.limit !== 30) search.set('limit', String(query.limit));
  return withSearch('/workshop/api/admin/uploads', search);
}

function privateObjectCleanupPath(
  query: ListWorkshopPrivateObjectCleanupQueryV1,
): string {
  const search = new URLSearchParams();
  if (query.cursor) {
    search.set('cursorPlannedAt', query.cursor.plannedAt);
    search.set('cursorPrivateObjectId', query.cursor.privateObjectId);
  }
  if (query.limit !== 30) search.set('limit', String(query.limit));
  return withSearch('/workshop/api/admin/private-objects', search);
}

function publicationCleanupPath(
  query: ListWorkshopPublicationCleanupQueryV1,
): string {
  const search = new URLSearchParams();
  if (query.cursor) {
    search.set('cursorPlannedAt', query.cursor.plannedAt);
    search.set('cursorCleanupBatchId', query.cursor.cleanupBatchId);
  }
  if (query.limit !== 30) search.set('limit', String(query.limit));
  return withSearch('/workshop/api/admin/publication-cleanups', search);
}

function scriptReviewReportCleanupPath(
  query: ListWorkshopScriptReviewReportCleanupQueryV1,
): string {
  const search = new URLSearchParams();
  if (query.cursor) {
    search.set('cursorPlannedAt', query.cursor.plannedAt);
    search.set('cursorPackageRecordId', query.cursor.packageRecordId);
  }
  if (query.limit !== 30) search.set('limit', String(query.limit));
  return withSearch('/workshop/api/admin/script-review-report-cleanups', search);
}

export async function getAdministrationUploadCleanup(
  query: ListWorkshopUploadCleanupQueryV1,
): Promise<WorkshopUploadCleanupReadModelV1> {
  return (await requestWorkshopData(
    uploadCleanupPath(query),
    workshopUploadCleanupListResponseCodec.decodedSchema,
  )).data;
}

export async function getAdministrationPrivateObjectCleanup(
  query: ListWorkshopPrivateObjectCleanupQueryV1,
): Promise<WorkshopPrivateObjectCleanupReadModelV2> {
  return (await requestWorkshopData(
    privateObjectCleanupPath(query),
    workshopPrivateObjectCleanupListResponseCodec.decodedSchema,
  )).data;
}

export async function getAdministrationPublicationCleanup(
  query: ListWorkshopPublicationCleanupQueryV1,
): Promise<WorkshopPublicationCleanupReadModelV2> {
  return (await requestWorkshopData(
    publicationCleanupPath(query),
    workshopPublicationCleanupListResponseCodec.decodedSchema,
  )).data;
}

export async function getAdministrationScriptReviewReportCleanup(
  query: ListWorkshopScriptReviewReportCleanupQueryV1,
): Promise<WorkshopScriptReviewReportCleanupReadModelV2> {
  return (await requestWorkshopData(
    scriptReviewReportCleanupPath(query),
    workshopScriptReviewReportCleanupListResponseCodec.decodedSchema,
  )).data;
}

/** The management rail's destinations and queue counts for the signed-in viewer. */
export async function getAdministrationNavigation(): Promise<WorkshopAdministrationNavigationViewV1> {
  return (await requestWorkshopData(
    '/workshop/api/admin/navigation',
    workshopAdministrationNavigationResponseCodec.decodedSchema,
  )).data;
}
