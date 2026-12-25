import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { is, sql } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import * as schema from '@daoyuan/database/workshop/schema';

/** What a running Workshop answers the next version's deployment gate: column names by table name. */
const workshopSchemaColumnsSchemaV1 = z.record(z.string(), z.array(z.string()));

export type WorkshopSchemaColumns = z.output<typeof workshopSchemaColumnsSchemaV1>;

export const workshopSchemaColumnsCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: workshopSchemaColumnsSchemaV1,
});

/**
 * The columns the connected database has now. It reads the system catalog
 * because the Production runtime role cannot read the migration journal, and
 * answers every Workshop table so that a later version can look for its own.
 */
export const readWorkshopSchemaColumns = Effect.fn('database.read_schema_columns')(function* (
  database: Pick<WorkshopDatabase, 'execute'>,
) {
  const { rows } = yield* portStep(() => database.execute<{ table: string; columns: string[] }>(sql`
    select c.relname::text as "table", array_agg(a.attname::text order by a.attnum) as "columns"
    from pg_catalog.pg_class c
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('r', 'p')
      and starts_with(c.relname::text, 'workshop_')
    group by c.relname
    order by c.relname
  `));
  return Object.fromEntries(rows.map(({ table, columns }) => [table, columns])) satisfies WorkshopSchemaColumns;
});

/** The `table.column` names this version's schema reads and `existing` lacks. */
export function missingWorkshopSchemaColumns(existing: WorkshopSchemaColumns): string[] {
  const tables: PgTable[] = Object.values(schema).filter((value) => is(value, PgTable));
  return tables.flatMap((table) => {
    const { name, columns } = getTableConfig(table);
    const present = new Set(existing[name]);
    return columns.filter((column) => !present.has(column.name)).map((column) => `${name}.${column.name}`);
  }).sort();
}
