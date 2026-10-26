import 'server-only';

import pMapImport from 'p-map';

import { WORKSHOP_CLEANUP_TOPIC_OWNERS } from './messages';
import {
  readWorkshopCleanupOutboxPage,
  type WorkshopCleanupOutboxTopic,
} from './outbox';
import {
  publishWorkshopCleanupOutboxRow,
  type WorkshopCleanupOutboxDelivery,
} from './publisher';

type PMap = typeof pMapImport;
const pMapModule = pMapImport as PMap | Readonly<{ default: PMap }>;
const pMap = typeof pMapModule === 'function' ? pMapModule : pMapModule.default;

const RECONCILIATION_PAGE_SIZE = 100;
const RECONCILIATION_SEND_CONCURRENCY = 5;
const OUTBOX_OVERDUE_MS = 2 * 60 * 60 * 1_000;

export type WorkshopCleanupOutboxReconciliationResult = Readonly<{
  topic: WorkshopCleanupOutboxTopic;
  attemptedCount: number;
  sentCount: number;
  failedCount: number;
  hasMore: boolean;
  oldestCreatedAt: Date | null;
}>;

/** Retries committed handoffs independently; failed rows remain durable for the next run. */
export function createWorkshopCleanupOutboxReconciler(delivery: WorkshopCleanupOutboxDelivery) {
  return async function reconcileWorkshopCleanupOutbox(
    topic: WorkshopCleanupOutboxTopic,
    environment?: Readonly<Record<string, string | undefined>>,
    now: Date = new Date(),
  ): Promise<WorkshopCleanupOutboxReconciliationResult> {
    const rows = await delivery.withDatabase(
      database => database.transaction(transaction => (
        readWorkshopCleanupOutboxPage(
          transaction,
          topic,
          RECONCILIATION_PAGE_SIZE + 1,
        )
      )),
      environment,
    );
    const page = rows.slice(0, RECONCILIATION_PAGE_SIZE);
    const results = await pMap(page, async (row) => {
      try {
        await publishWorkshopCleanupOutboxRow(delivery, row, environment, now);
        return Object.freeze({ sent: true, row });
      } catch (error) {
        delivery.reportFailure(error, {
          boundary: 'scheduled',
          subsystem: WORKSHOP_CLEANUP_TOPIC_OWNERS[topic],
          operation: 'reconcile_cleanup_outbox',
          workItemId: row.outboxId,
          retryable: true,
          errorProjection: delivery.projectFailure(error),
        });
        return Object.freeze({ sent: false, row });
      }
    }, { concurrency: RECONCILIATION_SEND_CONCURRENCY });
    const sentCount = results.filter(result => result.sent).length;
    const hasMore = rows.length > RECONCILIATION_PAGE_SIZE;
    const oldestCreatedAt = [
      ...results.filter(result => !result.sent).map(result => result.row),
      ...rows.slice(RECONCILIATION_PAGE_SIZE),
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
          // Each failed send has its own record; `morePending` means rows beyond this page.
          counters: {
            attemptedItems: page.length,
            sentItems: sentCount,
            failedItems: page.length - sentCount,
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
      attemptedCount: page.length,
      sentCount,
      failedCount: page.length - sentCount,
      hasMore,
      oldestCreatedAt,
    });
  };
}
