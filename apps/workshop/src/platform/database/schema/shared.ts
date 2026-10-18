import { sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

const JS_MAX_SAFE_INTEGER_LITERAL = String(Number.MAX_SAFE_INTEGER);

export const UUID_V7_PATTERN =
  '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';

export function uuidV7Check(column: AnyPgColumn) {
  return sql`${column}::text ~ ${sql.raw(`'${UUID_V7_PATTERN}'`)}`;
}

export function sha256Check(column: AnyPgColumn) {
  return sql`${column} ~ '^[0-9a-f]{64}$'`;
}

export function packageVersionCheck(column: AnyPgColumn) {
  return sql`${column} ~ '^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$'`;
}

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

export function versionedObjectEnvelopeCheck(column: AnyPgColumn) {
  return sql`(
    jsonb_typeof(${column}) = 'object'
    and jsonb_typeof(${column} -> 'schemaVersion') = 'number'
    and jsonb_typeof(${column} -> 'data') = 'object'
  ) is true`;
}
