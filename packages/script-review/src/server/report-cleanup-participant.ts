import 'server-only';

import { v7 as uuidV7 } from 'uuid';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { scheduleScriptReviewReportCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { createDrizzleScriptReviewReportCleanupPersistence } from './drizzle-report-cleanup-persistence';

/** An unpublished package whose deletion is about to cascade its submissions and attempts. */
export type ScriptReviewPackageDeletionSubject = Readonly<{
  packageRecordId: string;
  requestedAt: Date;
}>;

/**
 * The participant Editor's Drizzle package deletion joins before the package
 * row is deleted: copies the package's recorded reports into the cleanup
 * ledger and schedules one wake-up for them. It reads and writes only the
 * database, and returns the outbox IDs to hand off once the deletion commits.
 */
export function createDrizzleScriptReviewReportCleanupParticipant(): (
  transaction: WorkshopDatabaseTransaction,
  subject: ScriptReviewPackageDeletionSubject,
) => Promise<readonly string[]> {
  const persistence = createDrizzleScriptReviewReportCleanupPersistence();
  return (transaction, subject) => runPromise(Effect.gen(function* () {
    const transferred = yield* portStep(() => persistence.transferPackageReports(transaction, subject.packageRecordId));
    if (transferred === 0) return [];
    const scheduled = yield* portStep(() => scheduleScriptReviewReportCleanup(transaction, {
      outboxId: uuidV7(),
      packageRecordId: subject.packageRecordId,
      availableAt: subject.requestedAt,
    }));
    return scheduled.created ? [scheduled.outboxId] : [];
  }));
}
