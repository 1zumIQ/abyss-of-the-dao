import type { PGlite, Transaction } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { expect } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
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

/** Every reference to one column, and whether a JSON operator projects it. */
function columnReferences(
  queries: readonly QueryLogEntry[],
  column: string,
): readonly Readonly<{ reference: string; projected: boolean }>[] {
  const pattern = new RegExp(`"${column}"\\s*(->>?|#>>?|#-)?`, 'gu');
  return queries.flatMap(({ query }) => [...query.matchAll(pattern)].map((match) => ({
    reference: match[0],
    projected: match[1] !== undefined,
  })));
}

/**
 * Requires a request to read each named envelope column, and only through a
 * JSON operator, so no statement transfers the whole stored envelope.
 *
 * Matching is by column name across every statement, because Drizzle omits
 * the table qualifier whenever a statement has no join, and a view exposes its
 * source column's name — a qualifier-anchored check would silently pass over
 * exactly those statements, and over aliased ones.
 */
export function expectEnvelopeColumnsAreProjected(
  entries: readonly QueryLogEntry[],
  columns: readonly string[],
): void {
  for (const column of columns) {
    const references = columnReferences(entries, column);
    expect(references.length, `"${column}" is never read`).toBeGreaterThan(0);
    expect(references.filter(({ projected }) => !projected), `"${column}" is read whole`)
      .toEqual([]);
  }
}

const SNAPSHOT_TABLE = 'workshop_validation_snapshots';

/**
 * A request that asserts snapshot lineage must not transfer the sealed snapshot:
 * every reference to the envelope column inside the statements that touch the
 * snapshot table has to be a JSON operator projection.
 */
export function expectValidationSnapshotEnvelopesAreProjected(
  entries: readonly QueryLogEntry[],
): void {
  const snapshotQueries = entries.filter(({ query }) => query.includes(SNAPSHOT_TABLE));
  expect(snapshotQueries.length).toBeGreaterThan(0);
  expectEnvelopeColumnsAreProjected(snapshotQueries, ['content_envelope']);
}
