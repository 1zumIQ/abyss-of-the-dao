import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { WORKSHOP_CLEANUP_TOPIC_OWNERS, type WorkshopCleanupOutboxTopic } from './messages';
import { readWorkshopCleanupOutboxPage, type WorkshopCleanupOutboxRow } from './outbox';
import {
  publishWorkshopCleanupOutboxRows,
  WORKSHOP_CLEANUP_OUTBOX_BATCH_SIZE,
  type WorkshopCleanupOutboxDelivery,
} from './publisher';

// Bounds one scheduled run; rows beyond it wait for the next run and are reported.
const RECONCILIATION_MAX_PAGES = 5;
const OUTBOX_OVERDUE_MS = 2 * 60 * 60 * 1_000;

export type WorkshopCleanupOutboxReconciliationResult = Readonly<{
  topic: WorkshopCleanupOutboxTopic;
  attemptedCount: number;
  sentCount: number;
  failedCount: number;
  hasMore: boolean;
  oldestCreatedAt: Date | null;
}>;

/**
 * Retries committed handoffs independently; failed rows remain durable for the
 * next run, as do rows the page budget or `budget` leaves unsent.
 */
export function createWorkshopCleanupOutboxReconciler(delivery: WorkshopCleanupOutboxDelivery) {
  return function reconcileWorkshopCleanupOutbox(
    topic: WorkshopCleanupOutboxTopic,
    environment?: Readonly<Record<string, string | undefined>>,
    now: Date = new Date(),
    budget?: AbortSignal,
  ): Promise<WorkshopCleanupOutboxReconciliationResult> {
    return runPromise(Effect.gen(function* () {
      const failedRows: WorkshopCleanupOutboxRow[] = [];
      let sentCount = 0;
      let beyond: readonly WorkshopCleanupOutboxRow[] = [];
      let hasMore = false;
      for (let pageIndex = 0; pageIndex < RECONCILIATION_MAX_PAGES; pageIndex += 1) {
        // After the budget no page is read; rows already read and unsent stay pending.
        if (budget?.aborted) break;
        const excludedOutboxIds = failedRows.map(({ outboxId }) => outboxId);
        const rows = yield* portStep(() => delivery.withDatabase(
          database => database.transaction(transaction => (
            readWorkshopCleanupOutboxPage(
              transaction,
              topic,
              WORKSHOP_CLEANUP_OUTBOX_BATCH_SIZE + 1,
              excludedOutboxIds,
            )
          )),
          environment,
        ));
        const page = rows.slice(0, WORKSHOP_CLEANUP_OUTBOX_BATCH_SIZE);
        const outcomes = yield* publishWorkshopCleanupOutboxRows(delivery, page, {
          environment,
          now,
          budget,
          reportFailure: (error, row) => delivery.reportFailure(error, {
            boundary: 'scheduled',
            subsystem: WORKSHOP_CLEANUP_TOPIC_OWNERS[topic],
            operation: 'reconcile_cleanup_outbox',
            workItemId: row.outboxId,
            retryable: true,
          }),
        });
        failedRows.push(...page.filter((_row, index) => outcomes[index] === 'failed'));
        sentCount += outcomes.filter((outcome) => outcome === 'sent').length;
        beyond = [
          ...page.filter((_row, index) => outcomes[index] === 'unsent'),
          ...rows.slice(WORKSHOP_CLEANUP_OUTBOX_BATCH_SIZE),
        ];
        hasMore = beyond.length > 0;
        if (!hasMore) break;
      }
      const failedCount = failedRows.length;
      const attemptedCount = sentCount + failedCount;
      const oldestCreatedAt = [
        ...failedRows,
        ...beyond,
      ].sort((left, right) => (
        left.createdAt.getTime() - right.createdAt.getTime()
        || left.outboxId.localeCompare(right.outboxId)
      ))[0]?.createdAt ?? null;
      if (
        hasMore
        || (
          oldestCreatedAt !== null
          && now.getTime() - oldestCreatedAt.getTime() >= OUTBOX_OVERDUE_MS
        )
      ) {
        delivery.reportFailure(new Error('Workshop cleanup Outbox lane is overdue'), {
          level: 'warning',
          boundary: 'scheduled',
          subsystem: WORKSHOP_CLEANUP_TOPIC_OWNERS[topic],
          operation: 'cleanup_outbox_overdue',
          retryable: true,
          errorProjection: {
            kind: 'CleanupOutboxOverdue',
            classification: topic,
            retryable: true,
            // Each failed send has its own record; `morePending` means rows this
            // run left unsent, past its page budget or its pass budget.
            counters: {
              attemptedItems: attemptedCount,
              sentItems: sentCount,
              failedItems: failedCount,
              morePending: hasMore ? 1 : 0,
              ...(oldestCreatedAt === null ? {} : {
                oldestPendingSeconds: Math.max(0, Math.floor(
                  (now.getTime() - oldestCreatedAt.getTime()) / 1_000,
                )),
              }),
            },
          },
        });
      }
      return Object.freeze({
        topic,
        attemptedCount,
        sentCount,
        failedCount,
        hasMore,
        oldestCreatedAt,
      });
    }));
  };
}
