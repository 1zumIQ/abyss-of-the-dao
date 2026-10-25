import 'server-only';

import {
  projectWorkshopCleanupQueueFailure,
  sendWorkshopCleanupQueueMessage,
} from '#workshop/provider/cleanup-queues';
import { deferWorkshopTask } from '#workshop/provider/request-lifecycle';
import { withWorkshopDb } from '@/platform/database';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  decodeWorkshopCleanupOutboxPayload,
  deleteWorkshopCleanupOutbox,
  readWorkshopCleanupOutbox,
  type WorkshopCleanupOutboxRow,
} from '@daoyuan/database/workshop/cleanup-outbox';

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
  outboxId: string,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<WorkshopCleanupOutboxRow | null> {
  return withWorkshopDb(
    database => database.transaction(
      transaction => readWorkshopCleanupOutbox(transaction, outboxId),
    ),
    environment,
  );
}

async function deleteOutbox(
  outboxId: string,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<void> {
  await withWorkshopDb(
    database => database.transaction(
      transaction => deleteWorkshopCleanupOutbox(transaction, outboxId),
    ),
    environment,
  );
}

export async function publishWorkshopCleanupOutboxRow(
  row: WorkshopCleanupOutboxRow,
  environment: Readonly<Record<string, string | undefined>>,
  now: Date,
): Promise<WorkshopCleanupOutboxPublishResult> {
  const payload = decodeWorkshopCleanupOutboxPayload(row);
  const delaySeconds = queueDelaySeconds(row.availableAt, now);
  await sendWorkshopCleanupQueueMessage(
    row.topic,
    payload,
    delaySeconds === undefined ? {} : { delaySeconds },
  );
  await deleteOutbox(row.outboxId, environment);
  return Object.freeze({ status: 'sent', outboxId: row.outboxId });
}

export async function publishWorkshopCleanupOutbox(
  outboxId: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  now: Date = new Date(),
): Promise<WorkshopCleanupOutboxPublishResult> {
  const row = await readOutbox(outboxId, environment);
  if (!row) {
    return Object.freeze({ status: 'missing', outboxId });
  }
  return publishWorkshopCleanupOutboxRow(row, environment, now);
}

function reportHandoffFailure(error: unknown, outboxId: string): void {
  reportWorkshopFailure(error, {
    boundary: 'next-request',
    subsystem: 'monitoring',
    operation: 'publish_cleanup_outbox',
    workItemId: outboxId,
    retryable: true,
    errorProjection: projectWorkshopCleanupQueueFailure(error),
  });
}

/**
 * Hands committed Outbox rows to the Queue after the response. It never
 * throws: Queue and request-lifecycle availability stay outside the business
 * response contract, so failures are reported and the still-pending rows are
 * left for reconciliation.
 */
export function deferWorkshopCleanupOutbox(
  outboxId: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): void {
  try {
    deferWorkshopTask(async () => {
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
