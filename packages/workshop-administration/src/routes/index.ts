import type { Route } from 'next';

import { publisherIdSchema } from '@daoyuan/domain/mod-content/primitives';
import type {
  WorkshopPackageReleaseGovernanceCursorV1,
  WorkshopPackageGovernanceCursorV1,
  WorkshopPackageGovernanceDeletionFilter,
  WorkshopPackageGovernanceTypeFilter,
} from '@daoyuan/workshop-governance/moderation/domain';
import { workshopModerationPackageRecordIdSchema } from '@daoyuan/workshop-governance/moderation/domain';
import type { ListWorkshopPublishersQueryV1 } from '@daoyuan/workshop-governance/identity/domain';
import { wikiAuthoringUuidSchema } from '@daoyuan/workshop-administration/domain';
import type {
  WikiPackageEntriesFilter,
  WikiQueueQuery,
  WikiRunsQuery,
  WorkshopPrivateObjectCleanupCursorV1,
  WorkshopPublicationCleanupCursorV1,
  WorkshopScriptReviewReportCleanupCursorV1,
  WorkshopUploadCleanupCursorV1,
} from '@daoyuan/workshop-administration/domain';

type PublisherAdministrationListRouteQuery = Partial<Pick<
  ListWorkshopPublishersQueryV1,
  'cursor' | 'role' | 'search' | 'status'
>>;

type PublisherAdministrationDetailRouteQuery = Readonly<{
  punishmentCursorEventId?: string;
  punishmentCursorOccurredAt?: string;
  roleCursorEventId?: string;
  roleCursorOccurredAt?: string;
  workCursorLastPublishedAt?: string;
  workCursorPackageId?: string;
}>;

type PackageGovernanceRouteQuery = Readonly<{
  cursor?: WorkshopPackageGovernanceCursorV1 | null;
  search?: string;
  deletion?: WorkshopPackageGovernanceDeletionFilter;
  packageType?: WorkshopPackageGovernanceTypeFilter;
}>;

type PackageReleaseGovernanceRouteQuery = Readonly<{
  cursor?: WorkshopPackageReleaseGovernanceCursorV1 | null;
}>;

type CleanupAdministrationRouteQuery = Readonly<{
  uploadCursor?: WorkshopUploadCleanupCursorV1 | null;
  privateObjectCursor?: WorkshopPrivateObjectCleanupCursorV1 | null;
  publicationCursor?: WorkshopPublicationCleanupCursorV1 | null;
  scriptReviewReportCursor?: WorkshopScriptReviewReportCleanupCursorV1 | null;
}>;

/** A path with its defined parameters, for the pages here and the API reads behind them. */
export function withSearch(pathname: string, values: Readonly<Record<string, string | undefined>>): Route {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) search.set(key, value);
  }
  const encoded = search.toString();
  return (encoded.length === 0 ? pathname : `${pathname}?${encoded}`) as Route;
}

/** One server parser reads these from the page and from the API; the API adds `limit`. */
export function publisherListParameters(query: PublisherAdministrationListRouteQuery) {
  return {
    q: query.search || undefined,
    status: query.status === 'all' ? undefined : query.status,
    role: query.role === 'all' ? undefined : query.role,
    cursor: query.cursor ?? undefined,
  };
}

export function publisherAdministrationListRoute(
  query: PublisherAdministrationListRouteQuery = {},
): Route {
  return withSearch('/workshop/admin/publishers', publisherListParameters(query));
}

export function publisherAdministrationDetailRoute(
  rawPublisherId: string,
  query: PublisherAdministrationDetailRouteQuery = {},
): Route {
  const publisherId = publisherIdSchema.parse(rawPublisherId);
  return withSearch(
    `/workshop/admin/publishers/${encodeURIComponent(publisherId)}`,
    query,
  );
}

export function cardManifestAdministrationRoute(coreVersion?: string): Route {
  return withSearch('/workshop/admin/card-manifests', { coreVersion });
}

/** A work's Wiki entries tab, beside its versions, with the tab's search and filters. */
export function wikiPackageAdministrationRoute(
  rawPackageRecordId: string,
  query: Partial<WikiPackageEntriesFilter> = {},
): Route {
  const packageRecordId = workshopModerationPackageRecordIdSchema.parse(rawPackageRecordId);
  return withSearch(`/workshop/admin/packages/${encodeURIComponent(packageRecordId)}/wiki`, {
    q: query.search || undefined,
    kind: query.kind === undefined || query.kind === 'all' ? undefined : query.kind,
    show: query.show === undefined || query.show === 'all' ? undefined : query.show,
  });
}

export function wikiQueueParameters(query: Partial<WikiQueueQuery>) {
  return {
    queue: query.queue,
    q: query.search || undefined,
    work: query.packageRecordId ?? undefined,
    kind: query.kind === 'all' ? undefined : query.kind,
    model: query.model ?? undefined,
    cursorSortAt: query.cursor?.sortAt,
    cursorEntryId: query.cursor?.entryId,
  };
}

export function wikiRunsParameters(query: Partial<WikiRunsQuery>) {
  return {
    q: query.search || undefined,
    status: query.status === 'all' ? undefined : query.status,
    by: query.startedBy === 'anyone' ? undefined : query.startedBy,
    cursorStartedAt: query.cursor?.startedAt,
    cursorRunId: query.cursor?.runId,
  };
}

/** The page omits the default queue. API requests name it explicitly. */
export function wikiAdministrationRoute(query: Partial<WikiQueueQuery> = {}): Route {
  return withSearch('/workshop/admin/wiki', {
    ...wikiQueueParameters(query),
    queue: query.queue === 'unreviewed' ? undefined : query.queue,
  });
}

export function wikiRunsAdministrationRoute(query: Partial<WikiRunsQuery> = {}): Route {
  return withSearch('/workshop/admin/wiki/runs', wikiRunsParameters(query));
}

/** The Wiki editor of one released entry, by its bare entry UUID. */
export function wikiEntryAdministrationRoute(entryId: string): Route {
  return `/workshop/admin/wiki/entries/${wikiAuthoringUuidSchema.parse(entryId)}` as Route;
}

export function packageGovernanceParameters(query: PackageGovernanceRouteQuery) {
  return {
    q: query.search || undefined,
    packageType: query.packageType === 'all' ? undefined : query.packageType,
    deletion: query.deletion === 'all' ? undefined : query.deletion,
    cursorFirstPublishedAt: query.cursor?.firstPublishedAt,
    cursorPackageId: query.cursor?.packageId,
  };
}

export function packageGovernanceRoute(
  query: PackageGovernanceRouteQuery = {},
): Route {
  return withSearch('/workshop/admin/packages', packageGovernanceParameters(query));
}

export function packageReleaseParameters(query: PackageReleaseGovernanceRouteQuery) {
  return {
    cursorPublishedAt: query.cursor?.publishedAt,
    cursorReleaseId: query.cursor?.releaseId,
  };
}

export function packageReleaseGovernanceRoute(
  rawPackageRecordId: string,
  query: PackageReleaseGovernanceRouteQuery = {},
): Route {
  const packageRecordId = workshopModerationPackageRecordIdSchema.parse(
    rawPackageRecordId,
  );
  return withSearch(
    `/workshop/admin/packages/${encodeURIComponent(packageRecordId)}`,
    packageReleaseParameters(query),
  );
}

export function cleanupAdministrationRoute(
  query: CleanupAdministrationRouteQuery = {},
): Route {
  return withSearch('/workshop/admin/cleanup', {
    uploadCursorPlannedAt: query.uploadCursor?.plannedAt,
    uploadCursorId: query.uploadCursor?.uploadIntentId,
    privateObjectCursorPlannedAt: query.privateObjectCursor?.plannedAt,
    privateObjectCursorId: query.privateObjectCursor?.privateObjectId,
    publicationCursorPlannedAt: query.publicationCursor?.plannedAt,
    publicationCursorId: query.publicationCursor?.cleanupBatchId,
    scriptReviewReportCursorPlannedAt: query.scriptReviewReportCursor?.plannedAt,
    scriptReviewReportCursorId: query.scriptReviewReportCursor?.packageRecordId,
  });
}
