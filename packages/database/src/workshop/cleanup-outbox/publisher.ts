import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import type {
  SanitizedWorkshopError,
  WorkshopFailureReporter,
} from '@daoyuan/workshop-observability/failure/contract';

import {
  decodeWorkshopCleanupOutboxPayload,
  deleteWorkshopCleanupOutbox,
  readWorkshopCleanupOutbox,
  type WorkshopCleanupOutboxRow,
} from './outbox';
import type { WorkshopCleanupOutboxTopic } from './messages';

export type WorkshopCleanupOutboxDelivery = Readonly<{
  withDatabase: WorkshopDatabaseExecutor;
  sendMessage(
    topic: WorkshopCleanupOutboxTopic,
    payload: unknown,
    options: Readonly<{ delaySeconds?: number }>,
  ): Promise<void>;
  projectFailure(error: unknown): SanitizedWorkshopError;
  reportFailure: WorkshopFailureReporter;
}>;

const MAX_QUEUE_DELAY_SECONDS = 24 * 60 * 60;

type WorkshopCleanupOutboxPublishResult = Readonly<{
  status: 'sent' | 'missing';
  outboxId: string;
}>;

function queueDelaySeconds(availableAt: Date, now: Date): number | undefined {
  const delay = Math.ceil((availableAt.getTime() - now.getTime()) / 1_000);
  if (delay <= 0) return undefined;
  return Math.min(MAX_QUEUE_DELAY_SECONDS, delay);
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
  ): Effect.Effect<WorkshopCleanupOutboxPublishResult, unknown> {
    return Effect.gen(function* () {
      const row = yield* readOutbox(delivery.withDatabase, outboxId, environment);
      if (!row) {
        return Object.freeze({ status: 'missing', outboxId });
      }
      return yield* publishWorkshopCleanupOutboxRowEffect(delivery, row, environment, now);
    });
  }

  function reportHandoffFailure(error: unknown, outboxId: string): void {
    delivery.reportFailure(error, {
      boundary: 'next-request',
      subsystem: 'monitoring',
      operation: 'publish_cleanup_outbox',
      workItemId: outboxId,
      retryable: true,
      errorProjection: delivery.projectFailure(error),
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
    try {
      delivery.deferTask(() => runPromise(publishWorkshopCleanupOutbox(outboxId, environment).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => reportHandoffFailure(error, outboxId))),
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
