import { sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { WORKSHOP_STORED_ENTRY_RESOURCE_KINDS } from './enums';

const JS_MAX_SAFE_INTEGER_LITERAL = String(Number.MAX_SAFE_INTEGER);

/**
 * Drizzle's `bigint(..., { mode: 'number' })` maps PostgreSQL int8 values to
 * JavaScript numbers. Keep that database boundary inside the exact integer
 * range instead of accepting values that would be rounded by the driver.
 *
 * PostgreSQL CHECK constraints intentionally accept NULL, so the same helper
 * works for nullable lineage fields while their owning shape constraint
 * decides whether NULL is valid in the current state.
 */
export function jsSafeNonnegativeIntegerCheck(column: AnyPgColumn) {
  return sql`${column} between 0 and ${sql.raw(JS_MAX_SAFE_INTEGER_LITERAL)}`;
}

export function jsSafePositiveIntegerCheck(column: AnyPgColumn) {
  return sql`${column} between 1 and ${sql.raw(JS_MAX_SAFE_INTEGER_LITERAL)}`;
}

const STORED_ENTRY_RESOURCE_KIND_LIST = WORKSHOP_STORED_ENTRY_RESOURCE_KINDS
  .map((kind) => `'${kind}'`)
  .join(', ');

/** `column in (<stored entry resource kinds>)`, rendered from their one owner. */
export function storedEntryResourceKindCheck(column: AnyPgColumn) {
  return sql`${column} in (${sql.raw(STORED_ENTRY_RESOURCE_KIND_LIST)})`;
}

/** Pairs an environment with the public store its objects live in. */
export const publicStoreIdentityCheck = (environment: unknown, storeIdentity: unknown) => sql`(
  (${environment} = 'production' and ${storeIdentity} = 'workshop-blob-public')
  or (${environment} = 'preview' and ${storeIdentity} = 'workshop-preview-blob-public')
)`;
