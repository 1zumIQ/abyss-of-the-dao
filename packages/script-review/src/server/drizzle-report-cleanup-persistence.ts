import 'server-only';

import { and, asc, eq, type SQL } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopScriptReviewAttempts,
  workshopScriptReviewReportCleanups,
  workshopSubmissions,
} from '@daoyuan/database/workshop/schema';

import type {
  ScriptReviewReportCleanupItem,
  ScriptReviewReportCleanupPersistence,
} from './report-cleanup-persistence';

type CleanupRow = typeof workshopScriptReviewReportCleanups.$inferSelect;

const ledger = workshopScriptReviewReportCleanups;

function projectItem(row: CleanupRow): ScriptReviewReportCleanupItem {
  return Object.freeze({
    attemptId: row.attemptId,
    submissionId: row.submissionId,
    packageRecordId: row.packageRecordId,
    report: Object.freeze({
      pathname: row.reportPathname,
      sha256: row.reportSha256,
      byteLength: row.reportByteLength,
      etag: row.reportEtag,
    }),
    failureCount: row.failureCount,
  });
}

function pendingRow(attemptId: string, expectedFailureCount?: number) {
  return and(
    eq(ledger.attemptId, attemptId),
    eq(ledger.state, 'pending'),
    expectedFailureCount === undefined ? undefined : eq(ledger.failureCount, expectedFailureCount),
  );
}

/** Updates the matching pending row; false when another delivery settled or advanced it first. */
async function updatePendingRow(
  transaction: WorkshopDatabaseTransaction,
  where: SQL | undefined,
  values: Partial<typeof ledger.$inferInsert>,
): Promise<boolean> {
  const updated = await transaction.update(ledger).set(values).where(where)
    .returning({ attemptId: ledger.attemptId });
  return updated.length === 1;
}

export function createDrizzleScriptReviewReportCleanupPersistence(): ScriptReviewReportCleanupPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async transferPackageReports(transaction, packageRecordId) {
      // Submission before attempts, per the Workshop lock order that admission follows.
      await transaction.select({ submissionId: workshopSubmissions.submissionId })
        .from(workshopSubmissions)
        .where(eq(workshopSubmissions.packageRecordId, packageRecordId))
        .orderBy(asc(workshopSubmissions.submissionId))
        .for('no key update');
      // Every attempt, not only reported ones: a running settlement holds its
      // row, so it commits first and is copied, or later finds its row gone.
      const attempts = await transaction.select().from(workshopScriptReviewAttempts)
        .where(eq(workshopScriptReviewAttempts.packageRecordId, packageRecordId))
        .orderBy(asc(workshopScriptReviewAttempts.attemptId))
        .for('update');
      const reports = attempts.flatMap((attempt) => (
        attempt.reportPathname === null ? [] : [{
          attemptId: attempt.attemptId,
          submissionId: attempt.submissionId,
          packageRecordId: attempt.packageRecordId,
          reportPathname: attempt.reportPathname,
          reportSha256: attempt.reportSha256!,
          reportByteLength: attempt.reportByteLength!,
          reportEtag: attempt.reportEtag!,
        }]
      ));
      if (reports.length === 0) return 0;
      const inserted = await transaction.insert(ledger).values(reports)
        .onConflictDoNothing({ target: ledger.attemptId })
        .returning({ attemptId: ledger.attemptId });
      return inserted.length;
    },

    async readDueReports(transaction, { packageRecordId, now, limit }) {
      // Due rows sort first; one extra row tells whether more are due or when the next one is.
      const rows = await transaction.select().from(ledger)
        .where(and(eq(ledger.packageRecordId, packageRecordId), eq(ledger.state, 'pending')))
        .orderBy(asc(ledger.nextAttemptAt), asc(ledger.attemptId))
        .limit(limit + 1);
      const due = rows.filter((row) => row.nextAttemptAt!.getTime() <= now.getTime());
      return Object.freeze({
        items: Object.freeze(due.slice(0, limit).map(projectItem)),
        hasMoreDue: due.length > limit,
        nextAttemptAt: rows.find((row) => row.nextAttemptAt!.getTime() > now.getTime())?.nextAttemptAt ?? null,
      });
    },

    recordDeleted(transaction, attemptId) {
      // The guard stamps the settlement and clears the retry state.
      return updatePendingRow(transaction, pendingRow(attemptId), { state: 'deleted' });
    },

    recordBlocked(transaction, { attemptId, expectedFailureCount, failureCode }) {
      return updatePendingRow(transaction, pendingRow(attemptId, expectedFailureCount), {
        state: 'blocked',
        failureCount: expectedFailureCount + 1,
        failureCode,
      });
    },

    recordFailure(transaction, { attemptId, expectedFailureCount, failureCode, nextAttemptAt }) {
      return updatePendingRow(transaction, pendingRow(attemptId, expectedFailureCount), {
        failureCount: expectedFailureCount + 1,
        failureCode,
        nextAttemptAt,
      });
    },
  });
}
