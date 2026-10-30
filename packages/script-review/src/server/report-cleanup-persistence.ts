import 'server-only';

import type { ScriptReviewReportDescriptor } from './persistence';

/** One report object whose attempt left with its unpublished package. */
export type ScriptReviewReportCleanupItem = Readonly<{
  attemptId: string;
  submissionId: string;
  packageRecordId: string;
  report: ScriptReviewReportDescriptor;
  /** Failed delete executions so far; settling a failure compares and increments it. */
  failureCount: number;
}>;

/** A package's pending report deletions as one delivery sees them. */
export type ScriptReviewReportCleanupDue = Readonly<{
  /** Due rows, earliest first, at most the requested limit. */
  items: readonly ScriptReviewReportCleanupItem[];
  hasMoreDue: boolean;
  /** The earliest retry time of a pending row that is not yet due. */
  nextAttemptAt: Date | null;
}>;

/**
 * The report cleanup ledger. Rows are copied before their attempts cascade
 * away, settle `deleted` or `blocked` once, and are never removed. Settling
 * writes compare the row's state, so a duplicate delivery cannot regress it;
 * each returns whether it changed the row.
 */
export type ScriptReviewReportCleanupPersistence<Transaction> = Readonly<{
  /**
   * Locks the package's submissions and then every one of its attempts, so a
   * settlement either committed before and is copied or finds its attempt
   * gone, and copies each recorded report. Returns the rows it inserted.
   */
  transferPackageReports: (transaction: Transaction, packageRecordId: string) => Promise<number>;
  readDueReports: (
    transaction: Transaction,
    record: Readonly<{ packageRecordId: string; now: Date; limit: number }>,
  ) => Promise<ScriptReviewReportCleanupDue>;
  recordDeleted: (transaction: Transaction, attemptId: string) => Promise<boolean>;
  recordBlocked: (
    transaction: Transaction,
    record: Readonly<{ attemptId: string; expectedFailureCount: number; failureCode: string }>,
  ) => Promise<boolean>;
  recordFailure: (
    transaction: Transaction,
    record: Readonly<{
      attemptId: string;
      expectedFailureCount: number;
      failureCode: string;
      nextAttemptAt: Date;
    }>,
  ) => Promise<boolean>;
}>;
