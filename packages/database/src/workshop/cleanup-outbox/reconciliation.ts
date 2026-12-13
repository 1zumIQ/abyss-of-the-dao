import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { WORKSHOP_CLEANUP_TOPIC_OWNERS, type WorkshopCleanupOutboxTopic } from './messages';
import { readWorkshopCleanupOutboxPage, type WorkshopCleanupOutboxRow } from './outbox';
import {
  publishWorkshopCleanupOutboxRowEffect,
  type WorkshopCleanupOutboxDelivery,
} from './publisher';

const RECONCILIATION_PAGE_SIZE = 100;
const RECONCILIATION_SEND_CONCURRENCY = 5;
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
      type ReconciliationResult = Readonly<{ sent: boolean; row: WorkshopCleanupOutboxRow }>;
      const results: ReconciliationResult[] = [];
      const failedOutboxIds: string[] = [];
      let beyond: readonly WorkshopCleanupOutboxRow[] = [];
      let hasMore = false;
      for (let pageIndex = 0; pageIndex < RECONCILIATION_MAX_PAGES; pageIndex += 1) {
        // After the budget no page is read; rows already read and unsent stay pending.
        if (budget?.aborted) break;
        const excludedOutboxIds = [...failedOutboxIds];
        const rows = yield* portStep(() => delivery.withDatabase(
          database => database.transaction(transaction => (
            readWorkshopCleanupOutboxPage(
              transaction,
              topic,
              RECONCILIATION_PAGE_SIZE + 1,
              excludedOutboxIds,
            )
          )),
          environment,
        ));
        const page = rows.slice(0, RECONCILIATION_PAGE_SIZE);
        const pageResults = yield* Effect.forEach(page, (row) => Effect.suspend(() => {
          if (budget?.aborted) return Effect.succeed(null);
          return publishWorkshopCleanupOutboxRowEffect(delivery, row, environment, now).pipe(
            Effect.as<ReconciliationResult>(Object.freeze({ sent: true, row })),
            Effect.catchDefect(Effect.fail),
            Effect.catch((error) => Effect.sync((): ReconciliationResult => {
              delivery.reportFailure(error, {
                boundary: 'scheduled',
                subsystem: WORKSHOP_CLEANUP_TOPIC_OWNERS[topic],
                operation: 'reconcile_cleanup_outbox',
                workItemId: row.outboxId,
                retryable: true,
                errorProjection: delivery.projectFailure(error),
              });
              return Object.freeze({ sent: false, row });
            })),
          );
        }), { concurrency: RECONCILIATION_SEND_CONCURRENCY });
        const attempted = pageResults.filter(result => result !== null);
        results.push(...attempted);
        failedOutboxIds.push(
          ...attempted.filter(result => !result.sent).map(result => result.row.outboxId),
        );
        beyond = [
          ...page.filter((_row, index) => pageResults[index] === null),
          ...rows.slice(RECONCILIATION_PAGE_SIZE),
        ];
        hasMore = beyond.length > 0;
        if (!hasMore) break;
      }
      const attemptedCount = results.length;
      const sentCount = results.filter(result => result.sent).length;
      const failedCount = attemptedCount - sentCount;
      const oldestCreatedAt = [
        ...results.filter(result => !result.sent).map(result => result.row),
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
