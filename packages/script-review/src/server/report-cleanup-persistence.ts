import 'server-only';

import type { ScriptReviewReportDescriptor } from './persistence';

/** One report object whose attempt left with its unpublished package. */
export type ScriptReviewReportCleanupItem = Readonly<{
  attemptId: string;
  submissionId: string;
  packageRecordId: string;
  report: ScriptReviewReportDescriptor;
}>;

/** A package's pending report deletions as one delivery sees them. */
export type ScriptReviewReportCleanupPage = Readonly<{
  /** Pending rows, at most the requested limit. */
  items: readonly ScriptReviewReportCleanupItem[];
  hasMore: boolean;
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
  readPendingReports: (
    transaction: Transaction,
    record: Readonly<{ packageRecordId: string; limit: number }>,
  ) => Promise<ScriptReviewReportCleanupPage>;
  recordDeleted: (transaction: Transaction, attemptId: string) => Promise<boolean>;
  recordBlocked: (
    transaction: Transaction,
    record: Readonly<{ attemptId: string; failureCode: string }>,
  ) => Promise<boolean>;
  recordFailure: (
    transaction: Transaction,
    record: Readonly<{
      attemptId: string;
      failureCode: string;
    }>,
  ) => Promise<boolean>;
}>;
