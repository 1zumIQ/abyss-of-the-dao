import 'server-only';

import {
  WorkshopReviewProtocolSchemaVersion,
  listReviewDecisionsQuerySchemaV1,
  listReviewQueueQuerySchemaV1,
  reviewDecisionsCursorSchemaV1,
  reviewQueueCursorSchemaV1,
  type ListReviewDecisionsQueryV1,
  type ListReviewQueueQueryV1,
} from '@daoyuan/review/domain';
import { decodeCanonicalCursor } from '@/app/workshop/api/_lib/canonical-cursor';
import { z } from 'zod';

const LIMIT_PATTERN = /^(?:[1-9]|[1-9]\d|100)$/u;
const allowedReviewQueueQueryKeySchema = z.enum([
  'schemaVersion',
  'packageType',
  'lane',
  'cursor',
  'limit',
]);
const allowedReviewDecisionsQueryKeySchema = z.enum([
  'schemaVersion',
  'packageType',
  'cursor',
  'limit',
]);

/** The request's query values when each key is allowed and given once, at the current version. */
function readReviewListQueryValues(
  request: Request,
  allowedKeys: z.ZodType<string>,
): Map<string, string> | null {
  let entries: [string, string][];
  try {
    entries = Array.from(new URL(request.url).searchParams.entries());
  } catch {
    return null;
  }

  const values = new Map<string, string>();
  for (const [key, value] of entries) {
    if (!allowedKeys.safeParse(key).success || values.has(key)) {
      return null;
    }
    values.set(key, value);
  }
  const schemaVersion = values.get('schemaVersion');
  if (
    schemaVersion !== undefined
    && schemaVersion !== String(WorkshopReviewProtocolSchemaVersion)
  ) {
    return null;
  }
  return values;
}

/** The desk's Decided tab query: a type filter, a newest-first cursor and a page size. */
export function parseWorkshopReviewDecisionsQuery(
  request: Request,
): ListReviewDecisionsQueryV1 | null {
  const values = readReviewListQueryValues(request, allowedReviewDecisionsQueryKeySchema);
  if (!values) return null;
  const data: Record<string, unknown> = {};
  const packageType = values.get('packageType');
  if (packageType !== undefined) data.packageType = packageType;
  const limit = values.get('limit');
  if (limit !== undefined) {
    if (!LIMIT_PATTERN.test(limit)) return null;
    data.limit = Number(limit);
  }
  const cursor = values.get('cursor');
  if (cursor !== undefined) {
    try {
      data.cursor = decodeCanonicalCursor(cursor, reviewDecisionsCursorSchemaV1);
    } catch {
      return null;
    }
  }
  const parsed = listReviewDecisionsQuerySchemaV1.safeParse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data,
  });
  return parsed.success ? parsed.data : null;
}

export function parseWorkshopReviewQueueQuery(
  request: Request,
): ListReviewQueueQueryV1 | null {
  const values = readReviewListQueryValues(request, allowedReviewQueueQueryKeySchema);
  if (!values) return null;

  const data: Record<string, unknown> = {};
  const packageType = values.get('packageType');
  if (packageType !== undefined) data.packageType = packageType;
  const lane = values.get('lane');
  if (lane !== undefined) data.lane = lane;
  const limit = values.get('limit');
  if (limit !== undefined) {
    if (!LIMIT_PATTERN.test(limit)) return null;
    data.limit = Number(limit);
  }
  const cursor = values.get('cursor');
  if (cursor !== undefined) {
    try {
      data.cursor = decodeCanonicalCursor(cursor, reviewQueueCursorSchemaV1);
    } catch {
      return null;
    }
  }

  const parsed = listReviewQueueQuerySchemaV1.safeParse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data,
  });
  return parsed.success ? parsed.data : null;
}
