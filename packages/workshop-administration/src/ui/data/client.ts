'use client';
import {
  cardManifestAdministrationResponseCodec,
  listWorkshopPrivateObjectCleanupQuerySchemaV1,
  listWorkshopPublicationCleanupQuerySchemaV1,
  listWorkshopScriptReviewReportCleanupQuerySchemaV1,
  listWorkshopUploadCleanupQuerySchemaV1,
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
  packageGovernanceParameters,
  packageReleaseParameters,
  publisherListParameters,
  withSearch,
} from '@daoyuan/workshop-administration/routes';
import {
  requestWorkshopData,
} from '@daoyuan/workshop-client/data';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import {
  listWorkshopAdminHistoryQuerySchemaV1,
  listWorkshopPublisherWorksQuerySchemaV1,
  listWorkshopPublishersQuerySchemaV1,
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
  listWorkshopPackageGovernanceQuerySchemaV1,
  listWorkshopPackageReleaseGovernanceQuerySchemaV1,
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

/** A list's `limit` parameter; the server reads its own schema's default when it is left out. */
function limitParameter(
  querySchema: Readonly<{ shape: Readonly<{ limit: Readonly<{ parse(value: unknown): number }> }> }>,
  limit: number,
): string | undefined {
  return limit === querySchema.shape.limit.parse(undefined) ? undefined : String(limit);
}

function publisherListPath(query: ListWorkshopPublishersQueryV1): string {
  return withSearch('/workshop/api/admin/publishers', {
    ...publisherListParameters(query),
    limit: limitParameter(listWorkshopPublishersQuerySchemaV1, query.limit),
  });
}

function historyPath(
  pathname: string,
  query: ListWorkshopAdminHistoryQueryV1,
): string {
  return withSearch(pathname, {
    cursorOccurredAt: query.cursor?.occurredAt,
    cursorEventId: query.cursor?.eventId,
    limit: limitParameter(listWorkshopAdminHistoryQuerySchemaV1, query.limit),
  });
}

function worksPath(
  pathname: string,
  query: ListWorkshopPublisherWorksQueryV1,
): string {
  return withSearch(pathname, {
    cursorLastPublishedAt: query.cursor?.lastPublishedAt,
    cursorPackageId: query.cursor?.packageId,
    limit: limitParameter(listWorkshopPublisherWorksQuerySchemaV1, query.limit),
  });
}

/** Waits for one Workshop data envelope and returns its data. */
export function envelopeData<Value>(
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
  return withSearch('/workshop/api/admin/packages', {
    ...packageGovernanceParameters(query),
    limit: limitParameter(listWorkshopPackageGovernanceQuerySchemaV1, query.limit),
  });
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
  return withSearch(`/workshop/api/admin/packages/${encodeURIComponent(packageRecordId)}/releases`, {
    ...packageReleaseParameters(query),
    limit: limitParameter(listWorkshopPackageReleaseGovernanceQuerySchemaV1, query.limit),
  });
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
  return envelopeData(requestWorkshopData(
    withSearch('/workshop/api/admin/card-manifests', { coreVersion: coreVersion || undefined }),
    cardManifestAdministrationResponseCodec.decodedSchema,
    { subsystem: 'administration', operation: 'get_card_manifest' },
  ));
}

function uploadCleanupPath(query: ListWorkshopUploadCleanupQueryV1): string {
  return withSearch('/workshop/api/admin/uploads', {
    cursorPlannedAt: query.cursor?.plannedAt,
    cursorUploadIntentId: query.cursor?.uploadIntentId,
    limit: limitParameter(listWorkshopUploadCleanupQuerySchemaV1, query.limit),
  });
}

function privateObjectCleanupPath(query: ListWorkshopPrivateObjectCleanupQueryV1): string {
  return withSearch('/workshop/api/admin/private-objects', {
    cursorPlannedAt: query.cursor?.plannedAt,
    cursorPrivateObjectId: query.cursor?.privateObjectId,
    limit: limitParameter(listWorkshopPrivateObjectCleanupQuerySchemaV1, query.limit),
  });
}

function publicationCleanupPath(query: ListWorkshopPublicationCleanupQueryV1): string {
  return withSearch('/workshop/api/admin/publication-cleanups', {
    cursorPlannedAt: query.cursor?.plannedAt,
    cursorCleanupBatchId: query.cursor?.cleanupBatchId,
    limit: limitParameter(listWorkshopPublicationCleanupQuerySchemaV1, query.limit),
  });
}

function scriptReviewReportCleanupPath(query: ListWorkshopScriptReviewReportCleanupQueryV1): string {
  return withSearch('/workshop/api/admin/script-review-report-cleanups', {
    cursorPlannedAt: query.cursor?.plannedAt,
    cursorPackageRecordId: query.cursor?.packageRecordId,
    limit: limitParameter(listWorkshopScriptReviewReportCleanupQuerySchemaV1, query.limit),
  });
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
