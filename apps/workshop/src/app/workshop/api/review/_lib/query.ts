import 'server-only';

import {
  WorkshopReviewProtocolSchemaVersion,
  listReviewQueueQuerySchemaV1,
  reviewQueueCursorSchemaV1,
  type ListReviewQueueQueryV1,
} from '@/modules/review/domain';
import {
  decodeCanonicalCursor,
  encodeCanonicalCursor,
} from '@/app/workshop/api/_lib/canonical-cursor';
import { z } from 'zod';

const LIMIT_PATTERN = /^(?:[1-9]|[1-9]\d|100)$/u;
const allowedReviewQueueQueryKeySchema = z.enum([
  'schemaVersion',
  'packageType',
  'cursor',
  'limit',
]);

type ReviewQueueCursor = NonNullable<ListReviewQueueQueryV1['data']['cursor']>;

export function encodeWorkshopReviewQueueCursor(cursor: ReviewQueueCursor): string {
  const parsed = listReviewQueueQuerySchemaV1.parse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data: { cursor },
  }).data.cursor;
  if (parsed === null) throw new TypeError('Review queue cursor is required');
  return encodeCanonicalCursor(parsed, reviewQueueCursorSchemaV1);
}

export function parseWorkshopReviewQueueQuery(
  request: Request,
): ListReviewQueueQueryV1 | null {
  let entries: [string, string][];
  try {
    entries = Array.from(new URL(request.url).searchParams.entries());
  } catch {
    return null;
  }

  const values = new Map<string, string>();
  for (const [key, value] of entries) {
    if (!allowedReviewQueueQueryKeySchema.safeParse(key).success || values.has(key)) {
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
