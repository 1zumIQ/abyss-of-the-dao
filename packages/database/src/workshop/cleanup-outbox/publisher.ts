import 'server-only';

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

async function readOutbox(
  withDatabase: WorkshopDatabaseExecutor,
  outboxId: string,
  environment: Readonly<Record<string, string | undefined>> | undefined,
): Promise<WorkshopCleanupOutboxRow | null> {
  return withDatabase(
    database => database.transaction(
      transaction => readWorkshopCleanupOutbox(transaction, outboxId),
    ),
    environment,
  );
}

async function deleteOutbox(
  withDatabase: WorkshopDatabaseExecutor,
  outboxId: string,
  environment: Readonly<Record<string, string | undefined>> | undefined,
): Promise<void> {
  await withDatabase(
    database => database.transaction(
      transaction => deleteWorkshopCleanupOutbox(transaction, outboxId),
    ),
    environment,
  );
}

export async function publishWorkshopCleanupOutboxRow(
  delivery: WorkshopCleanupOutboxDelivery,
  row: WorkshopCleanupOutboxRow,
  environment: Readonly<Record<string, string | undefined>> | undefined,
  now: Date,
): Promise<WorkshopCleanupOutboxPublishResult> {
  const payload = decodeWorkshopCleanupOutboxPayload(row);
  const delaySeconds = queueDelaySeconds(row.availableAt, now);
  await delivery.sendMessage(
    row.topic,
    payload,
    delaySeconds === undefined ? {} : { delaySeconds },
  );
  await deleteOutbox(delivery.withDatabase, row.outboxId, environment);
  return Object.freeze({ status: 'sent', outboxId: row.outboxId });
}

/** Binds durable Outbox delivery to the deployment's database, queue and request lifetime. */
export function createWorkshopCleanupOutboxPublisher(
  delivery: WorkshopCleanupOutboxDelivery & Readonly<{
    deferTask(task: () => Promise<void>): void;
  }>,
) {
  async function publishWorkshopCleanupOutbox(
    outboxId: string,
    environment?: Readonly<Record<string, string | undefined>>,
    now: Date = new Date(),
  ): Promise<WorkshopCleanupOutboxPublishResult> {
    const row = await readOutbox(delivery.withDatabase, outboxId, environment);
    if (!row) {
      return Object.freeze({ status: 'missing', outboxId });
    }
    return publishWorkshopCleanupOutboxRow(delivery, row, environment, now);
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
      delivery.deferTask(async () => {
        try {
          await publishWorkshopCleanupOutbox(outboxId, environment);
        } catch (error) {
          reportHandoffFailure(error, outboxId);
        }
      });
    } catch (error) {
      reportHandoffFailure(error, outboxId);
    }
  }

  return Object.freeze({
    publish: publishWorkshopCleanupOutbox,
    defer: deferWorkshopCleanupOutbox,
  });
}
