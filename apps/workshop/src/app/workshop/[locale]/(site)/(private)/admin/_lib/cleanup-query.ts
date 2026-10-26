import {
  listWorkshopPrivateObjectCleanupQuerySchemaV1,
  listWorkshopPublicationCleanupQuerySchemaV1,
  listWorkshopUploadCleanupQuerySchemaV1,
  type ListWorkshopPrivateObjectCleanupQueryV1,
  type ListWorkshopPublicationCleanupQueryV1,
  type ListWorkshopUploadCleanupQueryV1,
} from '@daoyuan/workshop-governance/administration/domain';

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

export type CleanupAdministrationQueries = Readonly<{
  uploads: ListWorkshopUploadCleanupQueryV1;
  privateObjects: ListWorkshopPrivateObjectCleanupQueryV1;
  publications: ListWorkshopPublicationCleanupQueryV1;
}>;

function single(params: SearchParams, key: string): string | undefined | null {
  const value = params[key];
  return Array.isArray(value) ? null : value;
}

function cursorPair(
  plannedAt: string | undefined,
  resourceId: string | undefined,
): Readonly<{ plannedAt: string; resourceId: string }> | null | undefined {
  if (plannedAt === undefined && resourceId === undefined) return null;
  if (plannedAt === undefined || resourceId === undefined) return undefined;
  return { plannedAt, resourceId };
}

export function parseCleanupAdministrationQueries(
  params: SearchParams,
): CleanupAdministrationQueries | null {
  const allowed = new Set([
    'uploadCursorPlannedAt',
    'uploadCursorId',
    'privateObjectCursorPlannedAt',
    'privateObjectCursorId',
    'publicationCursorPlannedAt',
    'publicationCursorId',
  ]);
  if (!Object.keys(params).every((key) => allowed.has(key))) return null;
  const uploadPlannedAt = single(params, 'uploadCursorPlannedAt');
  const uploadId = single(params, 'uploadCursorId');
  const privatePlannedAt = single(params, 'privateObjectCursorPlannedAt');
  const privateId = single(params, 'privateObjectCursorId');
  const publicationPlannedAt = single(params, 'publicationCursorPlannedAt');
  const publicationId = single(params, 'publicationCursorId');
  if (
    uploadPlannedAt === null
    || uploadId === null
    || privatePlannedAt === null
    || privateId === null
    || publicationPlannedAt === null
    || publicationId === null
  ) return null;
  const uploadCursor = cursorPair(uploadPlannedAt, uploadId);
  const privateCursor = cursorPair(privatePlannedAt, privateId);
  const publicationCursor = cursorPair(publicationPlannedAt, publicationId);
  if (
    uploadCursor === undefined
    || privateCursor === undefined
    || publicationCursor === undefined
  ) return null;
  const uploads = listWorkshopUploadCleanupQuerySchemaV1.safeParse({
    cursor: uploadCursor ? {
      plannedAt: uploadCursor.plannedAt,
      uploadIntentId: uploadCursor.resourceId,
    } : null,
    limit: 30,
  });
  const privateObjects = listWorkshopPrivateObjectCleanupQuerySchemaV1.safeParse({
    cursor: privateCursor ? {
      plannedAt: privateCursor.plannedAt,
      privateObjectId: privateCursor.resourceId,
    } : null,
    limit: 30,
  });
  const publications = listWorkshopPublicationCleanupQuerySchemaV1.safeParse({
    cursor: publicationCursor ? {
      plannedAt: publicationCursor.plannedAt,
      cleanupBatchId: publicationCursor.resourceId,
    } : null,
    limit: 30,
  });
  return uploads.success && privateObjects.success && publications.success
    ? {
        uploads: uploads.data,
        privateObjects: privateObjects.data,
        publications: publications.data,
      }
    : null;
}
