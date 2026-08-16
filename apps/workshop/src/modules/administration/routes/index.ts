import type { Route } from 'next';

import { publisherIdSchema } from '@/modules/content/domain';
import type {
  WorkshopPackageReleaseGovernanceCursorV1,
  WorkshopPackageGovernanceCursorV1,
  WorkshopPackageGovernanceDeletionFilter,
  WorkshopPackageGovernanceTypeFilter,
} from '@/modules/moderation/domain';
import { workshopModerationPackageRecordIdSchema } from '@/modules/moderation/domain';
import type {
  WorkshopPrivateObjectCleanupCursorV1,
  WorkshopPublicationCleanupCursorV1,
  WorkshopUploadCleanupCursorV1,
} from '@/modules/administration/domain';

export type PublisherAdministrationListRouteQuery = Readonly<{
  cursor?: string | null;
  role?: 'admin' | 'all' | 'moderator';
  status?: 'active' | 'all' | 'banned';
}>;

export type PublisherAdministrationDetailRouteQuery = Readonly<{
  punishmentCursorEventId?: string;
  punishmentCursorOccurredAt?: string;
  releaseCursorPackageId?: string;
  releaseCursorPublishedAt?: string;
  releaseCursorVersion?: string;
  roleCursorEventId?: string;
  roleCursorOccurredAt?: string;
}>;

export type PackageGovernanceRouteQuery = Readonly<{
  cursor?: WorkshopPackageGovernanceCursorV1 | null;
  deletion?: WorkshopPackageGovernanceDeletionFilter;
  packageType?: WorkshopPackageGovernanceTypeFilter;
}>;

export type PackageReleaseGovernanceRouteQuery = Readonly<{
  cursor?: WorkshopPackageReleaseGovernanceCursorV1 | null;
}>;

export type CleanupAdministrationRouteQuery = Readonly<{
  uploadCursor?: WorkshopUploadCleanupCursorV1 | null;
  privateObjectCursor?: WorkshopPrivateObjectCleanupCursorV1 | null;
  publicationCursor?: WorkshopPublicationCleanupCursorV1 | null;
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

export function packageGovernanceRoute(
  query: PackageGovernanceRouteQuery = {},
): Route {
  return withSearch('/workshop/admin/packages', {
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
  });
}
