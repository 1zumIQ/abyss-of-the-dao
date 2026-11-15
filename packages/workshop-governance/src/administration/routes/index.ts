import type { Route } from 'next';

import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import type {
  WorkshopPackageReleaseGovernanceCursorV1,
  WorkshopPackageGovernanceCursorV1,
  WorkshopPackageGovernanceDeletionFilter,
  WorkshopPackageGovernanceTypeFilter,
} from '@daoyuan/workshop-governance/moderation/domain';
import { workshopModerationPackageRecordIdSchema } from '@daoyuan/workshop-governance/moderation/domain';
import type {
  WorkshopPrivateObjectCleanupCursorV1,
  WorkshopPublicationCleanupCursorV1,
  WorkshopScriptReviewReportCleanupCursorV1,
  WorkshopUploadCleanupCursorV1,
} from '@daoyuan/workshop-governance/administration/domain';

type PublisherAdministrationListRouteQuery = Readonly<{
  cursor?: string | null;
  search?: string;
  role?: 'admin' | 'all' | 'moderator';
  status?: 'active' | 'all' | 'banned';
}>;

type PublisherAdministrationDetailRouteQuery = Readonly<{
  punishmentCursorEventId?: string;
  punishmentCursorOccurredAt?: string;
  releaseCursorPackageId?: string;
  releaseCursorPublishedAt?: string;
  releaseCursorVersion?: string;
  roleCursorEventId?: string;
  roleCursorOccurredAt?: string;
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

function withSearch(pathname: string, values: Readonly<Record<string, string | undefined>>): Route {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) search.set(key, value);
  }
  const encoded = search.toString();
  return (encoded.length === 0 ? pathname : `${pathname}?${encoded}`) as Route;
}

export function publisherAdministrationListRoute(
  query: PublisherAdministrationListRouteQuery = {},
): Route {
  return withSearch('/workshop/admin/publishers', {
    q: query.search || undefined,
    status: query.status === undefined || query.status === 'all' ? undefined : query.status,
    role: query.role === undefined || query.role === 'all' ? undefined : query.role,
    cursor: query.cursor ?? undefined,
  });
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

/** The Wiki entries of a package, by its package ID. */
export function wikiPackageAdministrationRoute(rawPackageId: string): Route {
  const packageId = packageIdSchemaV1.parse(rawPackageId);
  return `/workshop/admin/wiki/packages/${encodeURIComponent(packageId)}` as Route;
}

/** The Wiki editor of one released entry, by its bare entry UUID. */
export function wikiEntryAdministrationRoute(entryId: string): Route {
  if (!/^[0-9a-f-]{36}$/u.test(entryId)) throw new TypeError('Expected an entry UUID');
  return `/workshop/admin/wiki/entries/${entryId}` as Route;
}

export function packageGovernanceRoute(
  query: PackageGovernanceRouteQuery = {},
): Route {
  return withSearch('/workshop/admin/packages', {
    q: query.search || undefined,
    packageType: query.packageType === undefined || query.packageType === 'all'
      ? undefined
      : query.packageType,
    deletion: query.deletion === undefined || query.deletion === 'all'
      ? undefined
      : query.deletion,
    cursorFirstPublishedAt: query.cursor?.firstPublishedAt,
    cursorPackageId: query.cursor?.packageId,
  });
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
    {
      cursorPublishedAt: query.cursor?.publishedAt,
      cursorReleaseId: query.cursor?.releaseId,
    },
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
