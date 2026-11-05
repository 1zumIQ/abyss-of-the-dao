import { sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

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
