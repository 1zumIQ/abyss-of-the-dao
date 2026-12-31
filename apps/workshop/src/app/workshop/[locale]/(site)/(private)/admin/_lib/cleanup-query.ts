import type { z } from 'zod';

import {
  listWorkshopPrivateObjectCleanupQuerySchemaV1,
  listWorkshopPublicationCleanupQuerySchemaV1,
  listWorkshopScriptReviewReportCleanupQuerySchemaV1,
  listWorkshopUploadCleanupQuerySchemaV1,
} from '@daoyuan/workshop-administration/domain';
import { readWorkshopQuery, type WorkshopSearchParams } from '@/app/workshop/_lib/query';

/** One section's query: both cursor parts or neither, at the lane's own page size. */
function parseSection<Query>(
  values: ReadonlyMap<string, string>,
  prefix: string,
  idField: string,
  schema: z.ZodType<Query>,
): Query | null {
  const plannedAt = values.get(`${prefix}CursorPlannedAt`);
  const id = values.get(`${prefix}CursorId`);
  if ((plannedAt === undefined) !== (id === undefined)) {
    return null;
  }
  const parsed = schema.safeParse({
    cursor: plannedAt === undefined ? null : { plannedAt, [idField]: id },
  });
  return parsed.success ? parsed.data : null;
}

export function parseCleanupAdministrationQueries(
  params: WorkshopSearchParams,
) {
  const values = readWorkshopQuery(params, [
    'uploadCursorPlannedAt',
    'uploadCursorId',
    'privateObjectCursorPlannedAt',
    'privateObjectCursorId',
    'publicationCursorPlannedAt',
    'publicationCursorId',
    'scriptReviewReportCursorPlannedAt',
    'scriptReviewReportCursorId',
  ]);
  if (!values) return null;
  const uploads = parseSection(
    values,
    'upload',
    'uploadIntentId',
    listWorkshopUploadCleanupQuerySchemaV1,
  );
  const privateObjects = parseSection(
    values,
    'privateObject',
    'privateObjectId',
    listWorkshopPrivateObjectCleanupQuerySchemaV1,
  );
  const publications = parseSection(
    values,
    'publication',
    'cleanupBatchId',
    listWorkshopPublicationCleanupQuerySchemaV1,
  );
  const scriptReviewReports = parseSection(
    values,
    'scriptReviewReport',
    'packageRecordId',
    listWorkshopScriptReviewReportCleanupQuerySchemaV1,
  );
  return uploads && privateObjects && publications && scriptReviewReports
    ? { uploads, privateObjects, publications, scriptReviewReports }
    : null;
}
