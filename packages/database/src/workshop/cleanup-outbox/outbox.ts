import 'server-only';

import * as Effect from 'effect/Effect';

import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  assetExpiryMessageCodec,
  assetGcMessageCodec,
  publicationCleanupMessageCodec,
  scriptReviewReportCleanupMessageCodec,
  type WorkshopCleanupOutboxTopic,
} from './messages';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopCleanupOutbox } from '@daoyuan/database/workshop/schema';
import { and, asc, eq, notInArray } from 'drizzle-orm';

export type WorkshopCleanupOutboxRow = typeof workshopCleanupOutbox.$inferSelect;

type WorkshopCleanupOutboxScheduleResult = Readonly<{
  outboxId: string;
  created: boolean;
}>;

type ScheduleOutboxInput = Readonly<{
  outboxId: string;
  topic: WorkshopCleanupOutboxTopic;
  aggregateId: string;
  payload: unknown;
  availableAt: Date;
}>;

function assertOutboxPayload(row: Readonly<Pick<
  WorkshopCleanupOutboxRow,
  'outboxId' | 'topic' | 'aggregateId' | 'payload'
>>): void {
  switch (row.topic) {
    case 'asset_expiry': {
      const message = assetExpiryMessageCodec.decode(row.payload);
      if (
        message.data.outboxId !== row.outboxId
        || message.data.uploadIntentId !== row.aggregateId
      ) {
        throw new Error('Asset expiry Outbox identity is inconsistent');
      }
      return;
    }
    case 'asset_gc': {
      const message = assetGcMessageCodec.decode(row.payload);
      if (
        message.data.outboxId !== row.outboxId
        || message.data.privateObjectId !== row.aggregateId
      ) {
        throw new Error('Asset GC Outbox identity is inconsistent');
      }
      return;
    }
    case 'publication_cleanup': {
      const message = publicationCleanupMessageCodec.decode(row.payload);
      if (
        message.data.outboxId !== row.outboxId
        || message.data.cleanupBatchId !== row.aggregateId
      ) {
        throw new Error('Publication cleanup Outbox identity is inconsistent');
      }
      return;
    }
    case 'script_review_report_cleanup': {
      const message = scriptReviewReportCleanupMessageCodec.decode(row.payload);
      if (
        message.data.outboxId !== row.outboxId
        || message.data.packageRecordId !== row.aggregateId
      ) {
        throw new Error('Script Review report cleanup Outbox identity is inconsistent');
      }
      return;
    }
    default: {
      const unknownTopic: never = row.topic;
      throw new Error(`Unknown Workshop cleanup Outbox topic ${String(unknownTopic)}`);
    }
  }
}

export function decodeWorkshopCleanupOutboxPayload(
  row: Readonly<Pick<
    WorkshopCleanupOutboxRow,
    'outboxId' | 'topic' | 'aggregateId' | 'payload'
  >>,
): unknown {
  assertOutboxPayload(row);
  return row.payload;
}

function scheduleOutbox(
  transaction: WorkshopDatabaseTransaction,
  input: ScheduleOutboxInput,
): Promise<WorkshopCleanupOutboxScheduleResult> {
  return runPromise(Effect.gen(function* () {
    const [inserted] = yield* awaitPort(transaction.insert(workshopCleanupOutbox).values({
      outboxId: input.outboxId,
      topic: input.topic,
      aggregateId: input.aggregateId,
      payload: input.payload,
      availableAt: input.availableAt,
    }).onConflictDoNothing({
      target: [workshopCleanupOutbox.topic, workshopCleanupOutbox.aggregateId],
    }).returning({ outboxId: workshopCleanupOutbox.outboxId }));
    if (inserted) {
      return Object.freeze({ outboxId: inserted.outboxId, created: true });
    }

    const [existing] = yield* awaitPort(transaction.select({
      outboxId: workshopCleanupOutbox.outboxId,
      topic: workshopCleanupOutbox.topic,
      aggregateId: workshopCleanupOutbox.aggregateId,
      payload: workshopCleanupOutbox.payload,
    }).from(workshopCleanupOutbox).where(and(
      eq(workshopCleanupOutbox.topic, input.topic),
      eq(workshopCleanupOutbox.aggregateId, input.aggregateId),
    )).limit(1));
    if (!existing) {
      return yield* Effect.fail(new Error('Workshop cleanup Outbox conflict disappeared'));
    }
    assertOutboxPayload(existing);
    return Object.freeze({ outboxId: existing.outboxId, created: false });
  }));
}

export function scheduleAssetExpiryCleanup(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    outboxId: string;
    uploadIntentId: string;
    availableAt: Date;
  }>,
): Promise<WorkshopCleanupOutboxScheduleResult> {
  const payload = assetExpiryMessageCodec.encode({
    outboxId: input.outboxId,
    uploadIntentId: input.uploadIntentId,
  });
  return scheduleOutbox(transaction, {
    outboxId: input.outboxId,
    topic: 'asset_expiry',
    aggregateId: input.uploadIntentId,
    payload,
    availableAt: input.availableAt,
  });
}

export function scheduleAssetGcCleanup(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    outboxId: string;
    privateObjectId: string;
    availableAt: Date;
  }>,
): Promise<WorkshopCleanupOutboxScheduleResult> {
  const payload = assetGcMessageCodec.encode({
    outboxId: input.outboxId,
    privateObjectId: input.privateObjectId,
  });
  return scheduleOutbox(transaction, {
    outboxId: input.outboxId,
    topic: 'asset_gc',
    aggregateId: input.privateObjectId,
    payload,
    availableAt: input.availableAt,
  });
}

export function schedulePublicationCleanup(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    outboxId: string;
    cleanupBatchId: string;
    availableAt: Date;
  }>,
): Promise<WorkshopCleanupOutboxScheduleResult> {
  const payload = publicationCleanupMessageCodec.encode({
    outboxId: input.outboxId,
    cleanupBatchId: input.cleanupBatchId,
  });
  return scheduleOutbox(transaction, {
    outboxId: input.outboxId,
    topic: 'publication_cleanup',
    aggregateId: input.cleanupBatchId,
    payload,
    availableAt: input.availableAt,
  });
}

/** One wake-up per deleted package; its report ledger rows hold the work. */
export function scheduleScriptReviewReportCleanup(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    outboxId: string;
    packageRecordId: string;
    availableAt: Date;
  }>,
): Promise<WorkshopCleanupOutboxScheduleResult> {
  const payload = scriptReviewReportCleanupMessageCodec.encode({
    outboxId: input.outboxId,
    packageRecordId: input.packageRecordId,
  });
  return scheduleOutbox(transaction, {
    outboxId: input.outboxId,
    topic: 'script_review_report_cleanup',
    aggregateId: input.packageRecordId,
    payload,
    availableAt: input.availableAt,
  });
}

export function readWorkshopCleanupOutbox(
  transaction: WorkshopDatabaseTransaction,
  outboxId: string,
): Promise<WorkshopCleanupOutboxRow | null> {
  return runPromise(Effect.map(
    portStep(() => transaction.select().from(workshopCleanupOutbox).where(
      eq(workshopCleanupOutbox.outboxId, outboxId),
    ).limit(1)),
    ([row]) => row ?? null,
  ));
}

/** Excludes rows that failed earlier in the same reconciliation, so later rows are reached. */
export function readWorkshopCleanupOutboxPage(
  transaction: WorkshopDatabaseTransaction,
  topic: WorkshopCleanupOutboxTopic,
  limit: number,
  excludedOutboxIds: readonly string[] = [],
): Promise<readonly WorkshopCleanupOutboxRow[]> {
  return transaction.select().from(workshopCleanupOutbox).where(and(
    eq(workshopCleanupOutbox.topic, topic),
    excludedOutboxIds.length === 0
      ? undefined
      : notInArray(workshopCleanupOutbox.outboxId, [...excludedOutboxIds]),
  )).orderBy(
    asc(workshopCleanupOutbox.createdAt),
    asc(workshopCleanupOutbox.outboxId),
  ).limit(limit);
}

export function deleteWorkshopCleanupOutbox(
  transaction: WorkshopDatabaseTransaction,
  outboxId: string,
): Promise<boolean> {
  return runPromise(Effect.map(
    portStep(() => transaction.delete(workshopCleanupOutbox).where(
      eq(workshopCleanupOutbox.outboxId, outboxId),
    ).returning({ outboxId: workshopCleanupOutbox.outboxId })),
    ([deleted]) => deleted !== undefined,
  ));
}
