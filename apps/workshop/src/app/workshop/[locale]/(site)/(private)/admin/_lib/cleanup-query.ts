import type { z } from 'zod';

import {
  listWorkshopPrivateObjectCleanupQuerySchemaV1,
  listWorkshopPublicationCleanupQuerySchemaV1,
  listWorkshopScriptReviewReportCleanupQuerySchemaV1,
  listWorkshopUploadCleanupQuerySchemaV1,
  type ListWorkshopPrivateObjectCleanupQueryV1,
  type ListWorkshopPublicationCleanupQueryV1,
  type ListWorkshopScriptReviewReportCleanupQueryV1,
  type ListWorkshopUploadCleanupQueryV1,
} from '@daoyuan/workshop-governance/administration/domain';

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

export type CleanupAdministrationQueries = Readonly<{
  uploads: ListWorkshopUploadCleanupQueryV1;
  privateObjects: ListWorkshopPrivateObjectCleanupQueryV1;
  publications: ListWorkshopPublicationCleanupQueryV1;
  scriptReviewReports: ListWorkshopScriptReviewReportCleanupQueryV1;
}>;

function single(params: SearchParams, key: string): string | undefined | null {
  const value = params[key];
  return Array.isArray(value) ? null : value;
}

/** One section's query: both cursor parts or neither. */
function parseSection<Query>(
  params: SearchParams,
  prefix: string,
  idField: string,
  schema: z.ZodType<Query>,
): Query | null {
  const plannedAt = single(params, `${prefix}CursorPlannedAt`);
  const id = single(params, `${prefix}CursorId`);
  if (plannedAt === null || id === null || (plannedAt === undefined) !== (id === undefined)) {
    return null;
  }
  const parsed = schema.safeParse({
    cursor: plannedAt === undefined ? null : { plannedAt, [idField]: id },
    limit: 30,
  });
  return parsed.success ? parsed.data : null;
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
    'scriptReviewReportCursorPlannedAt',
    'scriptReviewReportCursorId',
  ]);
  if (!Object.keys(params).every((key) => allowed.has(key))) return null;
  const uploads = parseSection(
    params,
    'upload',
    'uploadIntentId',
    listWorkshopUploadCleanupQuerySchemaV1,
  );
  const privateObjects = parseSection(
    params,
    'privateObject',
    'privateObjectId',
    listWorkshopPrivateObjectCleanupQuerySchemaV1,
  );
  const publications = parseSection(
    params,
    'publication',
    'cleanupBatchId',
    listWorkshopPublicationCleanupQuerySchemaV1,
  );
  const scriptReviewReports = parseSection(
    params,
    'scriptReviewReport',
    'packageRecordId',
    listWorkshopScriptReviewReportCleanupQuerySchemaV1,
  );
  return uploads && privateObjects && publications && scriptReviewReports
    ? { uploads, privateObjects, publications, scriptReviewReports }
    : null;
}
