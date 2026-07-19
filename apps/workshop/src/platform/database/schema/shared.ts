import { sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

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

export function versionedObjectEnvelopeCheck(column: AnyPgColumn) {
  return sql`(
    jsonb_typeof(${column}) = 'object'
    and jsonb_typeof(${column} -> 'schemaVersion') = 'number'
    and jsonb_typeof(${column} -> 'data') = 'object'
  ) is true`;
}
