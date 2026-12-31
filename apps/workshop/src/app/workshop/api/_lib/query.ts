import 'server-only';

import { decodeCanonicalCursor } from '@daoyuan/schema/canonical-cursor';
import type { z } from 'zod';
import { queryLimit, readWorkshopQuery, type WorkshopQuerySource } from '@/app/workshop/_lib/query';

const REVIEW_CURSOR_MAX_CHARS = 1_024;

/** Registry cursors stay opaque. Review cursors must decode to their canonical bytes. */
export function parseWorkshopList<Query>(
  source: WorkshopQuerySource,
  schema: z.ZodType<Query>,
  filters: readonly string[],
  options: { version?: number; cursor?: z.ZodType },
): Query | null {
  const { version, cursor } = options;
  const values = readWorkshopQuery(source, version === undefined
    ? [...filters, 'cursor', 'limit']
    : [...filters, 'cursor', 'limit', 'schemaVersion']);
  if (!values) return null;
  const supplied = values.get('schemaVersion');
  if (supplied !== undefined && supplied !== String(version)) return null;
  values.delete('schemaVersion');

  const data: Record<string, unknown> = Object.fromEntries(values);
  if (values.has('limit')) data.limit = queryLimit(values.get('limit'));
  const token = values.get('cursor');
  if (cursor && token !== undefined) {
    try {
      data.cursor = cursor.parse(decodeCanonicalCursor(token, REVIEW_CURSOR_MAX_CHARS));
    } catch {
      // A cursor this service did not issue is an invalid query.
      return null;
    }
  }
  const parsed = schema.safeParse(version === undefined ? data : { schemaVersion: version, data });
  return parsed.success ? parsed.data : null;
}
