import 'server-only';

import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopSubmissions,
} from '@daoyuan/database/workshop/schema';
import { and, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/** Joins a submission to the version workflow it was submitted from. */
export const waitingSubmissionWorkflowJoin = and(
  eq(workshopPackageVersionWorkflows.workItemId, workshopSubmissions.workItemId),
  eq(workshopPackageVersionWorkflows.packageRecordId, workshopSubmissions.packageRecordId),
)!;

/**
 * Whether a submission waits on the Review desk: its package is live, its version workflow awaits
 * review and its package type is one of the given types. The desk's queue and its count share it.
 */
export function waitingSubmissionCondition(packageTypes: readonly WorkshopPackageType[]): SQL {
  return and(
    isNull(workshopPackages.deletedAt),
    eq(workshopPackageVersionWorkflows.status, 'awaiting_review'),
    inArray(workshopPackages.type, [...packageTypes]),
  )!;
}

/**
 * Counts the submissions waiting on the Review desk of the given package types, reading at most
 * `limit` rows, so a long queue never scans the whole table; the management rail shows the count.
 */
export function countWaitingReviewSubmissions(
  transaction: WorkshopDatabaseTransaction,
  packageTypes: readonly WorkshopPackageType[],
  limit: number,
): Promise<number> {
  return runPromise(Effect.gen(function* () {
    if (packageTypes.length === 0) return 0;
    const rows = yield* awaitPort(transaction.select({ id: workshopSubmissions.submissionId })
      .from(workshopSubmissions)
      .innerJoin(
        workshopPackages,
        eq(workshopPackages.packageRecordId, workshopSubmissions.packageRecordId),
      )
      .innerJoin(workshopPackageVersionWorkflows, waitingSubmissionWorkflowJoin)
      .where(waitingSubmissionCondition(packageTypes))
      .limit(limit));
    return rows.length;
  }));
}
