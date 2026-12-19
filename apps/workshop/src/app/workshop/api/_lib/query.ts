import 'server-only';

import type { z } from 'zod';
import { queryLimit, readWorkshopQuery } from '@/app/workshop/_lib/query';
import { decodeCanonicalCursor } from './canonical-cursor';

/** Registry cursors stay opaque. Review cursors must decode to their canonical bytes. */
export function parseWorkshopList<Query>(
  request: Request,
  schema: z.ZodType<Query>,
  filters: readonly string[],
  options: { version?: number; cursor?: z.ZodType },
): Query | null {
  const { version, cursor } = options;
  const values = readWorkshopQuery(request, version === undefined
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
      data.cursor = decodeCanonicalCursor(token, cursor);
    } catch {
      return null;
    }
  }
  const parsed = schema.safeParse(version === undefined ? data : { schemaVersion: version, data });
  return parsed.success ? parsed.data : null;
}
