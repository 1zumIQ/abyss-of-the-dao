import { drizzle } from 'drizzle-orm/pglite';
import { expect } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import type { WorkshopDatabase } from '@/platform/database/server';
import * as workshopSchema from '@/platform/database/schema';
import type { WorkshopPGliteTestDatabase } from '../database/local-pglite';

export type QueryLogEntry = Readonly<{ query: string; params: readonly unknown[] }>;

/** Runs one operation on a transaction that records every statement it issues. */
export function inLoggedTransaction<Result>(
  database: WorkshopPGliteTestDatabase['database'],
  entries: QueryLogEntry[],
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  const loggedDatabase = drizzle(database, {
    schema: workshopSchema,
    logger: {
      logQuery(query, params) {
        entries.push({ query, params: [...params] });
      },
    },
  });
  return (loggedDatabase as unknown as WorkshopDatabase).transaction(operation);
}

const SNAPSHOT_TABLE = 'workshop_validation_snapshots';

/**
 * A request that asserts snapshot lineage must not transfer the sealed snapshot:
 * every reference to the envelope column has to be a JSON path projection.
 *
 * Matching is by column name inside the statements that touch the snapshot
 * table, because Drizzle omits the table qualifier whenever a statement has no
 * join — a qualifier-anchored check would silently pass over exactly those
 * statements, and over aliased ones.
 */
export function expectValidationSnapshotEnvelopesAreProjected(
  entries: readonly QueryLogEntry[],
): void {
  const snapshotQueries = entries.filter(({ query }) => query.includes(SNAPSHOT_TABLE));
  expect(snapshotQueries.length).toBeGreaterThan(0);

  const references = snapshotQueries.flatMap(({ query }) => (
    query.match(/"content_envelope"\s*(#>>?)?/gu) ?? []
  ));
  const projected = references.filter((reference) => reference.includes('#>'));

  expect(projected.length).toBeGreaterThan(0);
  expect(references).toHaveLength(projected.length);
}
