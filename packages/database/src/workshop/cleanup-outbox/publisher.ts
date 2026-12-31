import 'server-only';

import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import type { WorkshopFailureReporter } from '@daoyuan/workshop-observability/failure/contract';

import {
  decodeWorkshopCleanupOutboxPayload,
  deleteWorkshopCleanupOutbox,
  readWorkshopCleanupOutbox,
  type WorkshopCleanupOutboxRow,
} from './outbox';
import {
  WORKSHOP_CLEANUP_TOPIC_OWNERS,
  workshopQueueDelaySeconds,
  type WorkshopCleanupOutboxTopic,
} from './messages';

export type WorkshopCleanupOutboxDelivery = Readonly<{
  withDatabase: WorkshopDatabaseExecutor;
  sendMessage(
    topic: WorkshopCleanupOutboxTopic,
    payload: unknown,
    options: Readonly<{ delaySeconds?: number }>,
  ): Promise<void>;
  reportFailure: WorkshopFailureReporter;
}>;

/** Rows read, sent and deleted together: one reconciliation page, or one step of a larger handoff. */
export const WORKSHOP_CLEANUP_OUTBOX_BATCH_SIZE = 100;
const SEND_CONCURRENCY = 5;

/** What became of one row: only a `sent` row leaves the Outbox, and the budget ended before an `unsent` one. */
type CleanupOutboxRowOutcome = 'sent' | 'failed' | 'unsent';

/** A first send of a due row carries no delay. */
function queueDelaySeconds(availableAt: Date, now: Date): number | undefined {
  const delay = workshopQueueDelaySeconds(availableAt.getTime() - now.getTime());
  return delay <= 0 ? undefined : delay;
}

function sendRow(
  delivery: WorkshopCleanupOutboxDelivery,
  row: WorkshopCleanupOutboxRow,
  now: Date,
): Effect.Effect<void, unknown> {
  return portStep(() => {
    const payload = decodeWorkshopCleanupOutboxPayload(row);
    const delaySeconds = queueDelaySeconds(row.availableAt, now);
    return delivery.sendMessage(row.topic, payload, delaySeconds === undefined ? {} : { delaySeconds });
  });
}

/**
 * Sends committed rows to their Queues, then deletes the accepted ones in one
 * statement. Each send settles alone. A failed row is reported and stays
 * pending, as do all accepted rows when their deletion fails: consumers admit
 * the repeated message a later handoff then sends.
 */
export const publishWorkshopCleanupOutboxRows = Effect.fn('database.publish-cleanup-outbox-rows')(function* (
  delivery: WorkshopCleanupOutboxDelivery,
  rows: readonly WorkshopCleanupOutboxRow[],
  options: Readonly<{
    environment: Readonly<Record<string, string | undefined>> | undefined;
    now: Date;
    reportFailure: (error: unknown, row: WorkshopCleanupOutboxRow) => void;
    budget?: AbortSignal | undefined;
  }>,
): Effect.fn.Return<readonly CleanupOutboxRowOutcome[]> {
  const outcomes = yield* Effect.forEach(rows, (row) => Effect.suspend(() => {
    if (options.budget?.aborted) return Effect.succeed<CleanupOutboxRowOutcome>('unsent');
    return sendRow(delivery, row, options.now).pipe(
      Effect.as<CleanupOutboxRowOutcome>('sent'),
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync((): CleanupOutboxRowOutcome => {
        options.reportFailure(error, row);
        return 'failed';
      })),
    );
  }), { concurrency: SEND_CONCURRENCY });
  const accepted = rows.filter((_row, index) => outcomes[index] === 'sent');
  if (accepted.length === 0) return outcomes;
  return yield* portStep(() => delivery.withDatabase(
    database => database.transaction(transaction => (
      deleteWorkshopCleanupOutbox(transaction, accepted.map(({ outboxId }) => outboxId))
    )),
    options.environment,
  )).pipe(
    Effect.as(outcomes),
    failWithRecordedDefects,
    Effect.catch((error) => Effect.sync(() => {
      // One failed statement, so one report for each topic's owner.
      for (const row of new Map(accepted.map((row) => [row.topic, row])).values()) options.reportFailure(error, row);
      return outcomes.map((outcome) => outcome === 'sent' ? 'failed' : outcome);
    })),
  );
});

/** Binds durable Outbox delivery to the deployment's database, queue and request lifetime. */
export function createWorkshopCleanupOutboxPublisher(
  delivery: WorkshopCleanupOutboxDelivery & Readonly<{
    deferTask(task: () => Promise<void>): void;
  }>,
) {
  function reportHandoffFailure(error: unknown, outboxId: string, topic?: WorkshopCleanupOutboxTopic): void {
    delivery.reportFailure(error, {
      boundary: 'next-request',
      // Without its row, only the ID of the handoff is known, not whose cleanup it is.
      subsystem: topic === undefined ? 'monitoring' : WORKSHOP_CLEANUP_TOPIC_OWNERS[topic],
      operation: 'publish_cleanup_outbox',
      workItemId: outboxId,
      retryable: true,
    });
  }

  const publishWorkshopCleanupOutbox = Effect.fn('database.publish-cleanup-outbox')(function* (
    outboxIds: readonly string[],
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): Effect.fn.Return<void, unknown> {
    const rows = yield* portStep(() => delivery.withDatabase(
      database => database.transaction(transaction => readWorkshopCleanupOutbox(transaction, outboxIds)),
      environment,
    ));
    for (let start = 0; start < rows.length; start += WORKSHOP_CLEANUP_OUTBOX_BATCH_SIZE) {
      yield* publishWorkshopCleanupOutboxRows(
        delivery,
        rows.slice(start, start + WORKSHOP_CLEANUP_OUTBOX_BATCH_SIZE),
        {
          environment,
          now: new Date(),
          reportFailure: (error, row) => reportHandoffFailure(error, row.outboxId, row.topic),
        },
      );
    }
  });

  /**
   * Hands the Outbox rows one mutation committed to their Queues after the
   * response, in one task. It never throws: Queue and request-lifecycle
   * availability stay outside the business response contract, so failures are
   * reported and the still-pending rows are left for reconciliation.
   */
  function deferWorkshopCleanupOutbox(
    outboxIds: readonly string[],
    environment?: Readonly<Record<string, string | undefined>>,
  ): void {
    if (outboxIds.length === 0) return;
    const reportHandoff = (error: unknown) => {
      for (const outboxId of outboxIds) reportHandoffFailure(error, outboxId);
    };
    try {
      delivery.deferTask(() => runPromise(publishWorkshopCleanupOutbox(outboxIds, environment).pipe(
        failWithRecordedDefects,
        Effect.catch((error) => Effect.sync(() => reportHandoff(error))),
      )));
    } catch (error) {
      reportHandoff(error);
    }
  }

  return Object.freeze({ defer: deferWorkshopCleanupOutbox });
}
