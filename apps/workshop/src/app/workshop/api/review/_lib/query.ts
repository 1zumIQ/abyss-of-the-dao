import 'server-only';

import {
  WorkshopReviewProtocolSchemaVersion,
  listReviewQueueQuerySchemaV1,
  reviewQueueCursorSchemaV1,
  type ListReviewQueueQueryV1,
} from '@/modules/review/domain';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

const REVIEW_CURSOR_MAX_CHARS = 1_024;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/u;
const LIMIT_PATTERN = /^(?:[1-9]|[1-9]\d|100)$/u;
const allowedReviewQueueQueryKeySchema = z.enum([
  'schemaVersion',
  'packageType',
  'cursor',
  'limit',
]);

type ReviewQueueCursor = NonNullable<ListReviewQueueQueryV1['data']['cursor']>;

function decodeCanonicalCursor(value: string): ReviewQueueCursor {
  if (
    value.length === 0
    || value.length > REVIEW_CURSOR_MAX_CHARS
    || !BASE64URL_PATTERN.test(value)
  ) {
    throw new TypeError('Invalid review queue cursor');
  }
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.toString('base64url') !== value) {
    throw new TypeError('Non-canonical review queue cursor');
  }
  const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const decoded = reviewQueueCursorSchemaV1.parse(JSON.parse(json));
  if (requireCanonicalJson(decoded) !== json) {
    throw new TypeError('Non-canonical review queue cursor payload');
  }
  return decoded;
}

export function encodeWorkshopReviewQueueCursor(cursor: ReviewQueueCursor): string {
  const parsed = listReviewQueueQuerySchemaV1.parse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data: { cursor },
  }).data.cursor;
  if (parsed === null) throw new TypeError('Review queue cursor is required');
  return Buffer.from(requireCanonicalJson(parsed), 'utf8').toString('base64url');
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
      data.cursor = decodeCanonicalCursor(cursor);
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
