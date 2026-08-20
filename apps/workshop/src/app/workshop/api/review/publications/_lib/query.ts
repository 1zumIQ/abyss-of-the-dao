import 'server-only';

import { z } from 'zod';

import {
  workshopPublicationOperationsCursorSchema,
  workshopPublicationOperationsQuerySchema,
  type WorkshopPublicationOperationsQuery,
} from '@/modules/publication/domain';
import {
  decodeCanonicalCursor,
  encodeCanonicalCursor,
} from '@/app/workshop/api/_lib/canonical-cursor';

const LIMIT_PATTERN = /^(?:[1-9]|[1-4]\d|50)$/u;
const allowedQueryKeySchema = z.enum(['packageType', 'cursor', 'limit']);

export function encodeWorkshopPublicationOperationsCursor(
  cursor: NonNullable<WorkshopPublicationOperationsQuery['cursor']>,
): string {
  return encodeCanonicalCursor(cursor, workshopPublicationOperationsCursorSchema);
}

export function parseWorkshopPublicationOperationsQuery(
  request: Request,
): WorkshopPublicationOperationsQuery | null {
  let entries: [string, string][];
  try {
    entries = Array.from(new URL(request.url).searchParams.entries());
  } catch {
    return null;
  }

  const values = new Map<string, string>();
  for (const [key, value] of entries) {
    if (!allowedQueryKeySchema.safeParse(key).success || values.has(key)) return null;
    values.set(key, value);
  }

  const input: Record<string, unknown> = {};
  const packageType = values.get('packageType');
  if (packageType !== undefined) input.packageType = packageType;
  const limit = values.get('limit');
  if (limit !== undefined) {
    if (!LIMIT_PATTERN.test(limit)) return null;
    input.limit = Number(limit);
  }
  const cursor = values.get('cursor');
  if (cursor !== undefined) {
    try {
      input.cursor = decodeCanonicalCursor(
        cursor,
        workshopPublicationOperationsCursorSchema,
      );
    } catch {
      return null;
    }
  }

  const parsed = workshopPublicationOperationsQuerySchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
