import 'server-only';

import { and, asc, eq, gt, lte, or, sql } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopScriptReviewReportCleanups } from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/** A deleted package whose pending report deletions became overdue. */
export type ScriptReviewReportCleanupOverduePackage = Readonly<{
  packageRecordId: string;
  /** The oldest pending handoff time, at millisecond precision so it can page. */
  plannedAt: Date;
  pendingReportCount: number;
  /** When a pending row last failed, or null before any failure. */
  latestFailureAt: Date | null;
  /** The code of that latest failure. */
  failureCode: string | null;
}>;

export type ScriptReviewReportCleanupOverdueQuery = Readonly<{
  /** Packages qualify once a pending row's handoff time is at or before this instant. */
  cutoff: Date;
  /** Continues after this (plannedAt, packageRecordId) position. */
  cursor: Readonly<{ plannedAt: Date; packageRecordId: string }> | null;
  limit: number;
  /** Restricts the read to one package, or reads every package when null. */
  packageRecordId: string | null;
}>;

const ledger = workshopScriptReviewReportCleanups;

function plannedAt() {
  return sql<Date>`date_trunc('milliseconds', min(${ledger.createdAt}))`
    .mapWith(ledger.createdAt);
}

/**
 * Overdue packages for cleanup administration, oldest plan first. Only
 * pending rows count: deleted and blocked rows are settled history.
 */
export function listOverdueScriptReviewReportCleanupPackages(
  transaction: WorkshopDatabaseTransaction,
  query: ScriptReviewReportCleanupOverdueQuery,
): Promise<readonly ScriptReviewReportCleanupOverduePackage[]> {
  return runPromise(Effect.gen(function* () {
    const packagePlannedAt = plannedAt();
    const rows = yield* awaitPort(transaction.select({
      packageRecordId: ledger.packageRecordId,
      plannedAt: packagePlannedAt,
      pendingReportCount: sql<number>`count(*)::integer`,
      // Pending rows change only when an execution fails, so updatedAt is that failure's time.
      latestFailureAt: sql<Date | null>`max(${ledger.updatedAt})
        filter (where ${ledger.failureCode} is not null)`.mapWith(ledger.updatedAt),
      failureCode: sql<string | null>`(array_agg(${ledger.failureCode}
        order by ${ledger.updatedAt} desc, ${ledger.attemptId} desc)
        filter (where ${ledger.failureCode} is not null))[1]`,
    }).from(ledger)
      .where(and(
        eq(ledger.state, 'pending'),
        query.packageRecordId === null ? undefined : eq(ledger.packageRecordId, query.packageRecordId),
      ))
      .groupBy(ledger.packageRecordId)
      .having(and(
        lte(packagePlannedAt, query.cutoff),
        query.cursor ? or(
          gt(packagePlannedAt, query.cursor.plannedAt),
          and(
            eq(packagePlannedAt, query.cursor.plannedAt),
            gt(ledger.packageRecordId, query.cursor.packageRecordId),
          ),
        ) : undefined,
      ))
      .orderBy(asc(packagePlannedAt), asc(ledger.packageRecordId))
      .limit(query.limit));
    return Object.freeze(rows.map((row) => Object.freeze(row)));
  }));
}

/**
 * Locks a deleted package's report rows for an administrator's recovery
 * decision and counts the pending ones. Returns null when the ledger never
 * recorded a report for the package.
 */
export function lockScriptReviewReportCleanupPackage(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
): Promise<Readonly<{ pendingReportCount: number }> | null> {
  return runPromise(Effect.gen(function* () {
    const rows = yield* awaitPort(transaction.select({ state: ledger.state }).from(ledger)
      .where(eq(ledger.packageRecordId, packageRecordId))
      .orderBy(asc(ledger.attemptId))
      .for('update'));
    if (rows.length === 0) return null;
    return Object.freeze({
      pendingReportCount: rows.filter((row) => row.state === 'pending').length,
    });
  }));
}
