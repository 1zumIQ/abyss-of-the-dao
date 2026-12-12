import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

/** An in-memory Outbox lane: committed rows in creation order, which a sent row leaves. */
const lane = vi.hoisted(() => ({
  rows: [] as Array<{ outboxId: string; createdAt: Date } & Record<string, unknown>>,
}));

vi.mock('./outbox', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./outbox')>()),
  readWorkshopCleanupOutboxPage: async (
    _transaction: unknown,
    _topic: string,
    limit: number,
    excludedOutboxIds: readonly string[],
  ) => {
    const excluded = new Set(excludedOutboxIds);
    return lane.rows.filter(({ outboxId }) => !excluded.has(outboxId)).slice(0, limit);
  },
  deleteWorkshopCleanupOutbox: async (_transaction: unknown, outboxId: string) => {
    const before = lane.rows.length;
    lane.rows = lane.rows.filter((row) => row.outboxId !== outboxId);
    return lane.rows.length < before;
  },
}));

import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import { createWorkshopCleanupOutboxReconciler } from './reconciliation';

const now = new Date('2026-08-16T12:00:00.000Z');
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac32002';
const OVERDUE_MS = 2 * 60 * 60 * 1_000;

const database = {
  transaction: async <Result>(callback: (value: WorkshopDatabaseTransaction) => Promise<Result>) => (
    callback({} as WorkshopDatabaseTransaction)
  ),
} as WorkshopDatabase;
const withDatabase: WorkshopDatabaseExecutor = async (operation) => operation(database);

function row(index: number, ageMs: number) {
  const outboxId = `019b1022-8a8e-7a86-96e8-3d458ac3${index.toString(16).padStart(4, '0')}`;
  return {
    outboxId,
    topic: 'asset_expiry',
    aggregateId: uploadIntentId,
    payload: { schemaVersion: 1, data: { outboxId, uploadIntentId } },
    availableAt: now,
    createdAt: new Date(now.getTime() - ageMs + index),
  };
}

/** Lane sizes around the 100-row page and the five-page run. */
const sizeArb = fc.oneof(
  fc.integer({ min: 0, max: 30 }),
  fc.integer({ min: 95, max: 105 }),
  fc.integer({ min: 495, max: 505 }),
  fc.integer({ min: 0, max: 620 }),
);

describe('cleanup Outbox reconciliation', () => {
  it('attempts each committed row at most once per run, pages past failures and reports what it left pending', async () => {
    await fc.assert(
      fc.asyncProperty(
        sizeArb,
        fc.func(fc.boolean()),
        fc.option(fc.nat(520), { nil: undefined }),
        fc.constantFrom(60_000, OVERDUE_MS - 1_000, OVERDUE_MS + 1_000),
        async (size, fails, abortAfterSends, ageMs) => {
          const rows = Array.from({ length: size }, (_, index) => row(index, ageMs));
          lane.rows = [...rows];
          const failing = new Set(rows.filter(({ outboxId }) => fails(outboxId)).map(({ outboxId }) => outboxId));
          const budget = new AbortController();
          const sends: string[] = [];
          const reports: string[] = [];
          const reconcile = createWorkshopCleanupOutboxReconciler({
            withDatabase,
            sendMessage: async (_topic, payload) => {
              const { outboxId } = (payload as { data: { outboxId: string } }).data;
              sends.push(outboxId);
              if (abortAfterSends !== undefined && sends.length >= abortAfterSends) budget.abort();
              await Promise.resolve();
              if (failing.has(outboxId)) throw new Error('Queue rejected the row');
            },
            projectFailure: () => ({ kind: 'QueueRejected' }) as never,
            reportFailure: (_error, context) => {
              reports.push(context.operation);
            },
          });

          const result = await reconcile('asset_expiry', {}, now, budget.signal);

          // No row is sent twice in one run, and only a row whose send succeeded leaves the lane.
          expect(new Set(sends).size).toBe(sends.length);
          const sent = sends.filter((outboxId) => !failing.has(outboxId));
          expect(lane.rows.map(({ outboxId }) => outboxId).sort())
            .toEqual(rows.map(({ outboxId }) => outboxId).filter((outboxId) => !sent.includes(outboxId)).sort());
          expect(result).toMatchObject({
            attemptedCount: sends.length,
            sentCount: sent.length,
            failedCount: sends.length - sent.length,
          });
          // Failures never block the rows behind them: without a budget, a run reaches five pages of rows.
          if (abortAfterSends === undefined) expect(sends.length).toBe(Math.min(size, 500));
          expect(sends.length).toBeLessThanOrEqual(500);
          // A row left neither sent nor failed is reported as more pending.
          const unattempted = rows.filter(({ outboxId }) => !sends.includes(outboxId));
          expect(result.hasMore).toBe(unattempted.length > 0);
          const pending = rows.filter(({ outboxId }) => !sent.includes(outboxId));
          const oldest = pending.reduce<Date | null>(
            (min, { createdAt }) => (min === null || createdAt < min ? createdAt : min),
            null,
          );
          expect(result.oldestCreatedAt).toEqual(oldest);
          const overdue = result.hasMore || (oldest !== null && now.getTime() - oldest.getTime() >= OVERDUE_MS);
          expect(reports.includes('cleanup_outbox_overdue')).toBe(overdue);
          expect(reports.filter((operation) => operation === 'reconcile_cleanup_outbox'))
            .toHaveLength(sends.length - sent.length);
        },
      ),
      { numRuns: 60, seed: 20261219 },
    );
  });
});
