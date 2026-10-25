import type { PGlite, Transaction } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { expect } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import * as workshopSchema from '@daoyuan/database/workshop/schema';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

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

export type ReturnedRowsEntry = Readonly<{ query: string; rowCount: number }>;

type PGliteQueryClient = Pick<PGlite, 'query'> & Partial<Pick<PGlite, 'transaction'>>;

function observeReturnedRows<Client extends PGliteQueryClient>(
  client: Client,
  entries: ReturnedRowsEntry[],
): Client {
  return new Proxy(client, {
    get(target, property) {
      if (property === 'query') {
        return async (...args: Parameters<PGlite['query']>) => {
          const result = await target.query(...args);
          entries.push({ query: args[0], rowCount: result.rows.length });
          return result;
        };
      }
      if (property === 'transaction' && target.transaction) {
        const transaction = target.transaction.bind(target);
        return <Result>(
          operation: (inner: Transaction) => Promise<Result>,
        ): Promise<Result> => transaction((inner) => (
          operation(observeReturnedRows(inner, entries))
        ));
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function'
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  });
}

/** Runs one operation on a transaction that records how many rows each statement returned. */
export function inRowCountedTransaction<Result>(
  database: WorkshopPGliteTestDatabase['database'],
  entries: ReturnedRowsEntry[],
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  const countedDatabase = drizzle(observeReturnedRows(database, entries), {
    schema: workshopSchema,
  });
  return (countedDatabase as unknown as WorkshopDatabase).transaction(operation);
}

/** Complete cleanup-item rows returned by selects, excluding narrow projections. */
export function completeCleanupItemRowsRead(entries: readonly ReturnedRowsEntry[]): number {
  return entries
    .filter(({ query }) => (
      query.startsWith('select ')
      && query.includes('from "workshop_blob_cleanup_items"')
      && query.includes('"pathname"')
    ))
    .reduce((total, { rowCount }) => total + rowCount, 0);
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
