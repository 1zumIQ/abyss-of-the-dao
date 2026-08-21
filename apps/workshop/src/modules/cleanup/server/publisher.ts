import 'server-only';

import pMapImport from 'p-map';

import {
  projectWorkshopCleanupQueueFailure,
  sendWorkshopCleanupQueueMessage,
} from '#workshop/provider/cleanup-queues';
import { deferWorkshopTask } from '#workshop/provider/request-lifecycle';
import { withWorkshopDb } from '@/platform/database/server/client';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

import {
  decodeWorkshopCleanupOutboxPayload,
  deleteWorkshopCleanupOutbox,
  readWorkshopCleanupOutbox,
  readWorkshopCleanupOutboxPage,
  type WorkshopCleanupOutboxRow,
  type WorkshopCleanupOutboxTopic,
} from './outbox';

type PMap = typeof pMapImport;
const pMapModule = pMapImport as PMap | Readonly<{ default: PMap }>;
const pMap = typeof pMapModule === 'function' ? pMapModule : pMapModule.default;

const MAX_QUEUE_DELAY_SECONDS = 24 * 60 * 60;
const RECONCILIATION_PAGE_SIZE = 100;
const RECONCILIATION_SEND_CONCURRENCY = 5;
const OUTBOX_OVERDUE_MS = 2 * 60 * 60 * 1_000;

export type WorkshopCleanupOutboxPublishResult = Readonly<{
  status: 'sent' | 'missing';
  outboxId: string;
}>;

export type WorkshopCleanupOutboxReconciliationResult = Readonly<{
  topic: WorkshopCleanupOutboxTopic;
  attemptedCount: number;
  sentCount: number;
  failedCount: number;
  hasMore: boolean;
  oldestCreatedAt: Date | null;
}>;

function queueDelaySeconds(availableAt: Date, now: Date): number | undefined {
  const delay = Math.ceil((availableAt.getTime() - now.getTime()) / 1_000);
  if (delay <= 0) return undefined;
  return Math.min(MAX_QUEUE_DELAY_SECONDS, delay);
}

function subsystemForTopic(
  topic: WorkshopCleanupOutboxTopic,
): 'assets' | 'publication' {
  return topic === 'publication_cleanup' ? 'publication' : 'assets';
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

async function publishOutboxRow(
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
  return publishOutboxRow(row, environment, now);
}

/**
 * Keeps Queue availability outside the business response contract. Failures
 * are reported and the still-pending Outbox row is left for reconciliation.
 */
export function deferWorkshopCleanupOutbox(
  outboxId: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): void {
  deferWorkshopTask(async () => {
    try {
      await publishWorkshopCleanupOutbox(outboxId, environment);
    } catch (error) {
      reportWorkshopFailure(error, {
        boundary: 'next-request',
        subsystem: 'monitoring',
        operation: 'publish_cleanup_outbox',
        requestId: outboxId,
        retryable: true,
        errorProjection: projectWorkshopCleanupQueueFailure(error),
      });
    }
  });
}

export async function reconcileWorkshopCleanupOutbox(
  topic: WorkshopCleanupOutboxTopic,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  now: Date = new Date(),
): Promise<WorkshopCleanupOutboxReconciliationResult> {
  const rows = await withWorkshopDb(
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
      await publishOutboxRow(row, environment, now);
      return Object.freeze({ sent: true, row });
    } catch (error) {
      reportWorkshopFailure(error, {
        boundary: 'scheduled',
        subsystem: subsystemForTopic(topic),
        operation: 'reconcile_cleanup_outbox',
        requestId: row.outboxId,
        retryable: true,
        errorProjection: projectWorkshopCleanupQueueFailure(error),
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
    reportWorkshopFailure(new Error('Workshop cleanup Outbox lane is overdue'), {
      level: 'warning',
      boundary: 'scheduled',
      subsystem: subsystemForTopic(topic),
      operation: 'cleanup_outbox_overdue',
      retryable: true,
      errorProjection: {
        kind: 'CleanupOutboxOverdue',
        classification: topic,
        retryable: true,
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
}
