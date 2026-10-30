import { describe, expect, it, vi } from 'vitest';

import { scriptReviewReportFixtureIds } from '@daoyuan/script-review/testing/report-fixtures';

import { createMemoryScriptReviewReportStore, failedScriptReviewReport } from './__fixtures__/test-fixtures';
import { createScriptReviewReportCleanup } from './report-cleanup';
import type {
  ScriptReviewReportCleanupDue,
  ScriptReviewReportCleanupItem,
  ScriptReviewReportCleanupPersistence,
} from './report-cleanup-persistence';
import { writeScriptReviewReport } from './report-storage';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac36102';
const { attemptId, submissionId } = scriptReviewReportFixtureIds;
const now = new Date('2026-10-30T00:00:00Z');

type MemoryStore = ReturnType<typeof createMemoryScriptReviewReportStore>;

async function storedItem(memory: MemoryStore, failureCount = 0): Promise<ScriptReviewReportCleanupItem> {
  const report = await writeScriptReviewReport(memory.store, { packageRecordId, report: failedScriptReviewReport() });
  return { attemptId, submissionId, packageRecordId, report, failureCount };
}

function harness(memory: MemoryStore, due: Partial<ScriptReviewReportCleanupDue> & Pick<ScriptReviewReportCleanupDue, 'items'>) {
  const persistence = {
    transferPackageReports: vi.fn(),
    readDueReports: vi.fn(async () => ({ hasMoreDue: false, nextAttemptAt: null, ...due })),
    recordDeleted: vi.fn(async () => true),
    recordBlocked: vi.fn(async () => true),
    recordFailure: vi.fn(async () => true),
  } satisfies ScriptReviewReportCleanupPersistence<'transaction'>;
  const onBlocked = vi.fn();
  const cleanup = createScriptReviewReportCleanup({
    persistence,
    store: memory.store,
    runTransaction: (operation) => operation('transaction'),
    onBlocked,
    now: () => now,
  });
  return { cleanup, persistence, onBlocked };
}

describe('Script Review report cleanup', () => {
  it('acks a package without pending reports and waits for one still backing off', async () => {
    const memory = createMemoryScriptReviewReportStore();
    await expect(harness(memory, { items: [] }).cleanup.runCleanup(packageRecordId))
      .resolves.toEqual({ status: 'completed' });
    const retryAt = new Date('2026-10-30T00:05:00Z');
    await expect(harness(memory, { items: [], nextAttemptAt: retryAt }).cleanup.runCleanup(packageRecordId))
      .resolves.toEqual({ status: 'not_due', retryAt });
  });

  it('settles deleted and already absent objects, then continues with more due rows', async () => {
    const memory = createMemoryScriptReviewReportStore();
    const item = await storedItem(memory);
    const { cleanup, persistence } = harness(memory, { items: [item, item], hasMoreDue: true });

    await expect(cleanup.runCleanup(packageRecordId)).resolves.toEqual({ status: 'continue' });
    expect(memory.objects.size).toBe(0);
    expect(persistence.recordDeleted).toHaveBeenCalledTimes(2);
    expect(persistence.readDueReports).toHaveBeenCalledWith('transaction', { packageRecordId, now, limit: 4 });
  });

  it('keeps an object that is not the recorded one and settles its row blocked', async () => {
    const memory = createMemoryScriptReviewReportStore();
    const item = await storedItem(memory);
    const replaced = { ...item, report: { ...item.report, etag: '"another-object"' } };
    const { cleanup, persistence, onBlocked } = harness(memory, { items: [replaced] });

    await expect(cleanup.runCleanup(packageRecordId)).resolves.toEqual({ status: 'completed' });
    expect(memory.objects.has(item.report.pathname)).toBe(true);
    expect(persistence.recordBlocked).toHaveBeenCalledWith('transaction', {
      attemptId,
      expectedFailureCount: 0,
      failureCode: 'REPORT_IDENTITY_CONFLICT',
    });
    expect(onBlocked).toHaveBeenCalledWith(expect.objectContaining({ code: 'SCRIPT_REVIEW_REPORT_INTEGRITY' }), replaced);

    // A duplicate delivery that lost the race reports nothing again.
    const lost = harness(memory, { items: [replaced] });
    lost.persistence.recordBlocked.mockResolvedValue(false);
    await lost.cleanup.runCleanup(packageRecordId);
    expect(lost.onBlocked).not.toHaveBeenCalled();
  });

  it('backs a failed delete off exponentially, capped at an hour', async () => {
    const failing = createMemoryScriptReviewReportStore({ failDelete: true });
    const first = harness(failing, { items: [await storedItem(failing)] });

    await expect(first.cleanup.runCleanup(packageRecordId)).resolves.toEqual({
      status: 'retryable',
      retryAt: new Date('2026-10-30T00:01:00Z'),
      failure: { cause: expect.any(Error), code: 'REPORT_DELETE_FAILED', failureCount: 1 },
    });
    expect(first.persistence.recordFailure).toHaveBeenCalledWith('transaction', {
      attemptId,
      expectedFailureCount: 0,
      failureCode: 'REPORT_DELETE_FAILED',
      nextAttemptAt: new Date('2026-10-30T00:01:00Z'),
    });

    const later = createMemoryScriptReviewReportStore({ failDelete: true });
    await expect(harness(later, { items: [await storedItem(later, 2)] }).cleanup.runCleanup(packageRecordId))
      .resolves.toMatchObject({ retryAt: new Date('2026-10-30T00:04:00Z') });
    const capped = createMemoryScriptReviewReportStore({ failDelete: true });
    await expect(harness(capped, { items: [await storedItem(capped, 20)] }).cleanup.runCleanup(packageRecordId))
      .resolves.toMatchObject({ retryAt: new Date('2026-10-30T01:00:00Z') });
  });

  it('retries a delete the store did not confirm', async () => {
    const memory = createMemoryScriptReviewReportStore({ keepDeleted: true });
    const { cleanup } = harness(memory, { items: [await storedItem(memory)] });
    await expect(cleanup.runCleanup(packageRecordId)).resolves.toMatchObject({
      status: 'retryable',
      failure: { code: 'REPORT_DELETE_UNCONFIRMED', failureCount: 1 },
    });
  });

  it('throws when a settlement write fails, after the other objects settled', async () => {
    const memory = createMemoryScriptReviewReportStore();
    const item = await storedItem(memory);
    const { cleanup, persistence } = harness(memory, { items: [item, item] });
    const unavailable = new Error('Database unavailable');
    persistence.recordDeleted.mockRejectedValueOnce(unavailable);

    await expect(cleanup.runCleanup(packageRecordId)).rejects.toBe(unavailable);
    expect(persistence.recordDeleted).toHaveBeenCalledTimes(2);
  });
});
