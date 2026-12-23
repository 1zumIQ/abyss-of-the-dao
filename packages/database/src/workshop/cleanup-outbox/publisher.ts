import 'server-only';

import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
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

type WorkshopCleanupOutboxPublishResult = Readonly<{
  status: 'sent' | 'missing';
  outboxId: string;
}>;

/** A first send of a due row carries no delay. */
function queueDelaySeconds(availableAt: Date, now: Date): number | undefined {
  const delay = workshopQueueDelaySeconds(availableAt.getTime() - now.getTime());
  return delay <= 0 ? undefined : delay;
}

function readOutbox(
  withDatabase: WorkshopDatabaseExecutor,
  outboxId: string,
  environment: Readonly<Record<string, string | undefined>> | undefined,
): Effect.Effect<WorkshopCleanupOutboxRow | null, unknown> {
  return portStep(() => withDatabase(
    database => database.transaction(
      transaction => readWorkshopCleanupOutbox(transaction, outboxId),
    ),
    environment,
  ));
}

function deleteOutbox(
  withDatabase: WorkshopDatabaseExecutor,
  outboxId: string,
  environment: Readonly<Record<string, string | undefined>> | undefined,
): Effect.Effect<boolean, unknown> {
  return portStep(() => withDatabase(
    database => database.transaction(
      transaction => deleteWorkshopCleanupOutbox(transaction, outboxId),
    ),
    environment,
  ));
}

/** Sends one committed row to its Queue, then deletes it. */
export function publishWorkshopCleanupOutboxRowEffect(
  delivery: WorkshopCleanupOutboxDelivery,
  row: WorkshopCleanupOutboxRow,
  environment: Readonly<Record<string, string | undefined>> | undefined,
  now: Date,
): Effect.Effect<WorkshopCleanupOutboxPublishResult, unknown> {
  return Effect.gen(function* () {
    const payload = decodeWorkshopCleanupOutboxPayload(row);
    const delaySeconds = queueDelaySeconds(row.availableAt, now);
    yield* portStep(() => delivery.sendMessage(
      row.topic,
      payload,
      delaySeconds === undefined ? {} : { delaySeconds },
    ));
    yield* deleteOutbox(delivery.withDatabase, row.outboxId, environment);
    return Object.freeze({ status: 'sent', outboxId: row.outboxId });
  });
}

export function publishWorkshopCleanupOutboxRow(
  delivery: WorkshopCleanupOutboxDelivery,
  row: WorkshopCleanupOutboxRow,
  environment: Readonly<Record<string, string | undefined>> | undefined,
  now: Date,
): Promise<WorkshopCleanupOutboxPublishResult> {
  return runPromise(publishWorkshopCleanupOutboxRowEffect(delivery, row, environment, now));
}

/** Binds durable Outbox delivery to the deployment's database, queue and request lifetime. */
export function createWorkshopCleanupOutboxPublisher(
  delivery: WorkshopCleanupOutboxDelivery & Readonly<{
    deferTask(task: () => Promise<void>): void;
  }>,
) {
  function publishWorkshopCleanupOutbox(
    outboxId: string,
    environment?: Readonly<Record<string, string | undefined>>,
    now: Date = new Date(),
    onRow?: (row: WorkshopCleanupOutboxRow) => void,
  ): Effect.Effect<WorkshopCleanupOutboxPublishResult, unknown> {
    return Effect.gen(function* () {
      const row = yield* readOutbox(delivery.withDatabase, outboxId, environment);
      if (!row) {
        return Object.freeze({ status: 'missing', outboxId });
      }
      onRow?.(row);
      return yield* publishWorkshopCleanupOutboxRowEffect(delivery, row, environment, now);
    });
  }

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

  /**
   * Hands committed Outbox rows to the Queue after the response. It never
   * throws: Queue and request-lifecycle availability stay outside the business
   * response contract, so failures are reported and the still-pending rows are
   * left for reconciliation.
   */
  function deferWorkshopCleanupOutbox(
    outboxId: string,
    environment?: Readonly<Record<string, string | undefined>>,
  ): void {
    let topic: WorkshopCleanupOutboxTopic | undefined;
    try {
      delivery.deferTask(() => runPromise(publishWorkshopCleanupOutbox(outboxId, environment, undefined, (row) => {
        topic = row.topic;
      }).pipe(
        failWithRecordedDefects,
        Effect.catch((error) => Effect.sync(() => reportHandoffFailure(error, outboxId, topic))),
        Effect.asVoid,
      )));
    } catch (error) {
      reportHandoffFailure(error, outboxId);
    }
  }

  return Object.freeze({
    publish: promiseFunction(publishWorkshopCleanupOutbox),
    defer: deferWorkshopCleanupOutbox,
  });
}
