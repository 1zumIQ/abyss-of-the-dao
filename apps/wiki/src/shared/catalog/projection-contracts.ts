import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import * as z from 'zod';

export const WIKI_CATALOG_PROJECTION_REVISION_HEADER =
  'X-Daoyuan-Catalog-Revision';
export const WIKI_CATALOG_RESPONSE_MAX_BYTES = 2 * 1_024 * 1_024;

export const publishedVersionSchema = z.enum(PUBLISHED_VERSION_KEYS);
export const catalogRecordIdSchema = z.number().int().safe().nonnegative();
export const CATALOG_PROJECTION_MAX_RECORDS = 4_096;
export const CATALOG_PROJECTION_MAX_TEXT_LENGTH = 64 * 1_024;
const CATALOG_PROJECTION_MAX_TOTAL_TEXT_LENGTH = 512 * 1_024;

export function addUniqueIdIssues(
  entries: readonly Readonly<{ id: number }>[],
  path: string,
  context: z.RefinementCtx,
): void {
  const ids = new Set<number>();
  for (const [index, entry] of entries.entries()) {
    if (ids.has(entry.id)) {
      context.addIssue({
        code: 'custom',
        path: [path, index, 'id'],
        message: 'Catalog projection ids must be unique',
      });
    }
    ids.add(entry.id);
  }
}

export function addTotalTextLengthIssue(
  values: readonly string[],
  path: string,
  context: z.RefinementCtx,
): void {
  const totalLength = values.reduce(
    (length, value) => length + value.length,
    0,
  );
  if (totalLength > CATALOG_PROJECTION_MAX_TOTAL_TEXT_LENGTH) {
    context.addIssue({
      code: 'custom',
      path: [path],
      message: 'Catalog projection text budget exceeded',
    });
  }
}
