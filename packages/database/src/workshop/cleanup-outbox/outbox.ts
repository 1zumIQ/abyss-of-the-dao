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

type OutboxMessage = Pick<WorkshopCleanupOutboxRow, 'outboxId' | 'topic' | 'aggregateId' | 'payload'>;
type ScheduleOutboxInput = OutboxMessage & Pick<WorkshopCleanupOutboxRow, 'availableAt'>;

/** Bind each topic's enqueue and readback to the same aggregate identity. */
function cleanupMessage<Data extends { outboxId: string }>(
  topic: WorkshopCleanupOutboxTopic,
  codec: { encode(data: Data): unknown; decode(input: unknown): { data: Data } },
  aggregateId: (data: Data) => string,
) {
  return {
    schedule(transaction: WorkshopDatabaseTransaction, input: Data & { availableAt: Date }) {
      // The codec strips scheduling metadata. Only the topic's own fields reach the queue.
      return scheduleOutbox(transaction, {
        topic, outboxId: input.outboxId, aggregateId: aggregateId(input),
        availableAt: input.availableAt, payload: codec.encode(input),
      });
    },
    verify(row: OutboxMessage) {
      const { data } = codec.decode(row.payload);
      if (row.topic !== topic || row.outboxId !== data.outboxId || row.aggregateId !== aggregateId(data)) {
        throw new Error(`Workshop ${topic} Outbox identity is inconsistent`);
      }
    },
  };
}

const messages = {
  asset_expiry: cleanupMessage('asset_expiry', assetExpiryMessageCodec, data => data.uploadIntentId),
  asset_gc: cleanupMessage('asset_gc', assetGcMessageCodec, data => data.privateObjectId),
  publication_cleanup: cleanupMessage('publication_cleanup', publicationCleanupMessageCodec, data => data.cleanupBatchId),
  script_review_report_cleanup: cleanupMessage('script_review_report_cleanup', scriptReviewReportCleanupMessageCodec, data => data.packageRecordId),
} satisfies Record<WorkshopCleanupOutboxTopic, unknown>;

export function decodeWorkshopCleanupOutboxPayload(row: OutboxMessage): unknown {
  messages[row.topic].verify(row);
  // Forward the original validated bytes, including any additive fields.
  return row.payload;
}

function scheduleOutbox(
  transaction: WorkshopDatabaseTransaction,
  input: ScheduleOutboxInput,
): Promise<WorkshopCleanupOutboxScheduleResult> {
  return runPromise(Effect.gen(function* () {
    const [inserted] = yield* awaitPort(transaction.insert(workshopCleanupOutbox).values(input).onConflictDoNothing({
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
    messages[existing.topic].verify(existing);
    return Object.freeze({ outboxId: existing.outboxId, created: false });
  }));
}

export const scheduleAssetExpiryCleanup = messages.asset_expiry.schedule;
export const scheduleAssetGcCleanup = messages.asset_gc.schedule;
export const schedulePublicationCleanup = messages.publication_cleanup.schedule;
/** One wake-up per deleted package; its report ledger rows hold the work. */
export const scheduleScriptReviewReportCleanup = messages.script_review_report_cleanup.schedule;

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
