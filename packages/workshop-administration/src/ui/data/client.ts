'use client';
import {
  cardManifestAdministrationResponseCodec,
  workshopAdministrationNavigationResponseCodec,
  workshopPrivateObjectCleanupListResponseCodec,
  workshopPublicationCleanupListResponseCodec,
  workshopScriptReviewReportCleanupListResponseCodec,
  workshopUploadCleanupListResponseCodec,
  type CardManifestAdministrationView,
  type ListWorkshopPrivateObjectCleanupQueryV1,
  type ListWorkshopPublicationCleanupQueryV1,
  type ListWorkshopScriptReviewReportCleanupQueryV1,
  type ListWorkshopUploadCleanupQueryV1,
  type WorkshopAdministrationNavigationViewV1,
  type WorkshopPrivateObjectCleanupReadModelV2,
  type WorkshopPublicationCleanupReadModelV2,
  type WorkshopScriptReviewReportCleanupReadModelV2,
  type WorkshopUploadCleanupReadModelV1,
} from '@daoyuan/workshop-administration/domain';
import {
  requestWorkshopData,
} from '@daoyuan/workshop-client/data';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import {
  workshopPublisherDetailResponseSchemaV1,
  workshopPublisherListResponseSchemaV1,
  workshopPublisherPunishmentHistoryResponseSchemaV1,
  workshopPublisherWorksResponseSchemaV1,
  workshopPublisherRoleHistoryResponseSchemaV1,
  type ListWorkshopAdminHistoryQueryV1,
  type ListWorkshopPublisherWorksQueryV1,
  type ListWorkshopPublishersQueryV1,
  type WorkshopPublisherDetailReadModelV1,
  type WorkshopPublisherListReadModelV1,
  type WorkshopPublisherPunishmentHistoryReadModelV1,
  type WorkshopPublisherWorksReadModelV1,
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
  roles: ListWorkshopAdminHistoryQueryV1;
  works: ListWorkshopPublisherWorksQueryV1;
}>;

export type PublisherAdministrationDetailData = Readonly<{
  publisher: WorkshopPublisherDetailReadModelV1;
  punishments: WorkshopPublisherPunishmentHistoryReadModelV1;
  roleHistory: WorkshopPublisherRoleHistoryReadModelV1;
  works: WorkshopPublisherWorksReadModelV1;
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

function worksPath(
  pathname: string,
  query: ListWorkshopPublisherWorksQueryV1,
): string {
  const search = new URLSearchParams();
  if (query.cursor) {
    search.set('cursorLastPublishedAt', query.cursor.lastPublishedAt);
    search.set('cursorPackageId', query.cursor.packageId);
  }
  if (query.limit !== 50) search.set('limit', String(query.limit));
  return withSearch(pathname, search);
}

/** Waits for one Workshop data envelope and returns its data. */
function envelopeData<Value>(
  request: Promise<{ readonly data: Value }>,
): Promise<Value> {
  return runPromise(Effect.map(awaitPort(request), (response) => response.data));
}

export function getAdministrationPublishers(
  query: ListWorkshopPublishersQueryV1,
): Promise<WorkshopPublisherListReadModelV1> {
  return envelopeData(requestWorkshopData(
    publisherListPath(query),
    workshopPublisherListResponseSchemaV1,
    { subsystem: 'administration', operation: 'list_publishers' },
  ));
}

export function getAdministrationPublisherDetail(
  publisherId: string,
  queries: PublisherAdministrationDetailQueries,
): Promise<PublisherAdministrationDetailData> {
  const base = `/workshop/api/admin/publishers/${encodeURIComponent(publisherId)}`;
  return runPromise(Effect.gen(function* () {
    const [publisher, punishments, works, roleHistory] = yield* Effect.all([
      awaitPort(requestWorkshopData(base, workshopPublisherDetailResponseSchemaV1, { subsystem: 'administration', operation: 'get_publisher' })),
      awaitPort(requestWorkshopData(
        historyPath(`${base}/punishments`, queries.punishments),
        workshopPublisherPunishmentHistoryResponseSchemaV1,
        { subsystem: 'administration', operation: 'list_punishments' },
      )),
      awaitPort(requestWorkshopData(
        worksPath(`${base}/works`, queries.works),
        workshopPublisherWorksResponseSchemaV1,
        { subsystem: 'administration', operation: 'list_publisher_works' },
      )),
      awaitPort(requestWorkshopData(
        historyPath(
          `/workshop/api/admin/roles/${encodeURIComponent(publisherId)}`,
          queries.roles,
        ),
        workshopPublisherRoleHistoryResponseSchemaV1,
        { subsystem: 'administration', operation: 'list_role_history' },
      )),
    ], { concurrency: 'unbounded' });
    return {
      publisher: publisher.data,
      punishments: punishments.data,
      roleHistory: roleHistory.data,
      works: works.data,
    };
  }));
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

export function getAdministrationPackages(
  query: ListWorkshopPackageGovernanceQueryV1,
): Promise<WorkshopPackageGovernanceReadModelV1> {
  return envelopeData(requestWorkshopData(
    packageGovernancePath(query),
    workshopPackageGovernanceResponseCodec.decodedSchema,
    { subsystem: 'moderation', operation: 'list_published_packages' },
  ));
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

export function getAdministrationPackageReleases(
  packageRecordId: string,
  query: ListWorkshopPackageReleaseGovernanceQueryV1,
): Promise<WorkshopPackageReleaseGovernanceReadModelV1> {
  return envelopeData(requestWorkshopData(
    packageReleasePath(packageRecordId, query),
    workshopPackageReleaseGovernanceResponseCodec.decodedSchema,
    { subsystem: 'moderation', operation: 'read_package_releases' },
  ));
}

export function getAdministrationCardManifest(
  coreVersion?: string,
): Promise<CardManifestAdministrationView> {
  const search = new URLSearchParams();
  if (coreVersion) search.set('coreVersion', coreVersion);
  return envelopeData(requestWorkshopData(
    withSearch('/workshop/api/admin/card-manifests', search),
    cardManifestAdministrationResponseCodec.decodedSchema,
    { subsystem: 'administration', operation: 'get_card_manifest' },
  ));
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

export function getAdministrationUploadCleanup(
  query: ListWorkshopUploadCleanupQueryV1,
): Promise<WorkshopUploadCleanupReadModelV1> {
  return envelopeData(requestWorkshopData(
    uploadCleanupPath(query),
    workshopUploadCleanupListResponseCodec.decodedSchema,
    { subsystem: 'administration', operation: 'list_upload_cleanup' },
  ));
}

export function getAdministrationPrivateObjectCleanup(
  query: ListWorkshopPrivateObjectCleanupQueryV1,
): Promise<WorkshopPrivateObjectCleanupReadModelV2> {
  return envelopeData(requestWorkshopData(
    privateObjectCleanupPath(query),
    workshopPrivateObjectCleanupListResponseCodec.decodedSchema,
    { subsystem: 'administration', operation: 'list_private_object_cleanup' },
  ));
}

export function getAdministrationPublicationCleanup(
  query: ListWorkshopPublicationCleanupQueryV1,
): Promise<WorkshopPublicationCleanupReadModelV2> {
  return envelopeData(requestWorkshopData(
    publicationCleanupPath(query),
    workshopPublicationCleanupListResponseCodec.decodedSchema,
    { subsystem: 'administration', operation: 'list_publication_cleanup' },
  ));
}

export function getAdministrationScriptReviewReportCleanup(
  query: ListWorkshopScriptReviewReportCleanupQueryV1,
): Promise<WorkshopScriptReviewReportCleanupReadModelV2> {
  return envelopeData(requestWorkshopData(
    scriptReviewReportCleanupPath(query),
    workshopScriptReviewReportCleanupListResponseCodec.decodedSchema,
    { subsystem: 'administration', operation: 'list_script_review_report_cleanup' },
  ));
}

/** The management rail's destinations and queue counts for the signed-in viewer. */
export function getAdministrationNavigation(): Promise<WorkshopAdministrationNavigationViewV1> {
  return envelopeData(requestWorkshopData(
    '/workshop/api/admin/navigation',
    workshopAdministrationNavigationResponseCodec.decodedSchema,
    { subsystem: 'administration', operation: 'get_navigation' },
  ));
}
