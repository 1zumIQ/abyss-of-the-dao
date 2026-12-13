import { setImmediate } from 'node:timers/promises';

import { describe, expect, it, vi } from 'vitest';

import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { scriptReviewReportFixtureIds } from '@daoyuan/script-review/testing/report-fixtures';

import { createMemoryScriptReviewReportStore, failedScriptReviewReport } from './__fixtures__/test-fixtures';
import { createScriptReviewReportCleanup } from './report-cleanup';
import type {
  ScriptReviewReportCleanupPage,
  ScriptReviewReportCleanupItem,
  ScriptReviewReportCleanupPersistence,
} from './report-cleanup-persistence';
import { writeScriptReviewReport, type ScriptReviewReportEraser } from './report-storage';
import { runPromise } from '@daoyuan/effect-kit/run';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac36102';
const { attemptId, laterAttemptId, submissionId } = scriptReviewReportFixtureIds;

type MemoryStore = ReturnType<typeof createMemoryScriptReviewReportStore>;

async function storedItem(memory: MemoryStore, id: string = attemptId): Promise<ScriptReviewReportCleanupItem> {
  const report = await runPromise(writeScriptReviewReport(memory.store, {
    packageRecordId,
    report: failedScriptReviewReport({ attemptId: id }),
  }));
  return { attemptId: id, submissionId, packageRecordId, report };
}

function harness(
  memory: MemoryStore,
  due: Partial<ScriptReviewReportCleanupPage> & Pick<ScriptReviewReportCleanupPage, 'items'>,
  overrides: Readonly<{ store?: ScriptReviewReportEraser; runner?: EffectRunner }> = {},
) {
  const persistence = {
    transferPackageReports: vi.fn(),
    readPendingReports: vi.fn(async () => ({ hasMore: false, ...due })),
    recordDeleted: vi.fn<ScriptReviewReportCleanupPersistence<'transaction'>['recordDeleted']>(async () => true),
    recordBlocked: vi.fn(async () => true),
    recordFailure: vi.fn(async () => true),
  } satisfies ScriptReviewReportCleanupPersistence<'transaction'>;
  const onBlocked = vi.fn();
  const cleanup = createScriptReviewReportCleanup({
    persistence,
    store: overrides.store ?? memory.store,
    runTransaction: (operation) => operation('transaction'),
    onBlocked,
    ...(overrides.runner === undefined ? {} : { runner: overrides.runner }),
  });
  return { cleanup, persistence, onBlocked };
}

describe('Script Review report cleanup', () => {
  it('settles deleted and already absent objects, then continues with more pending rows', async () => {
    const memory = createMemoryScriptReviewReportStore();
    const item = await storedItem(memory);
    const absent = await storedItem(memory, laterAttemptId);
    memory.objects.delete(absent.report.pathname);
    const { cleanup, persistence } = harness(memory, { items: [item, absent], hasMore: true });

    await expect(cleanup.runCleanup(packageRecordId)).resolves.toEqual({ status: 'continue' });
    expect(memory.objects.size).toBe(0);
    expect(persistence.recordDeleted.mock.calls).toEqual(expect.arrayContaining([
      ['transaction', attemptId],
      ['transaction', laterAttemptId],
    ]));
    expect(persistence.readPendingReports).toHaveBeenCalledWith('transaction', { packageRecordId, limit: 4 });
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
      failureCode: 'REPORT_IDENTITY_CONFLICT',
    });
    expect(onBlocked).toHaveBeenCalledWith(expect.objectContaining({ code: 'SCRIPT_REVIEW_REPORT_INTEGRITY' }), replaced);

    // A duplicate delivery that lost the race reports nothing again.
    const lost = harness(memory, { items: [replaced] });
    lost.persistence.recordBlocked.mockResolvedValue(false);
    await lost.cleanup.runCleanup(packageRecordId);
    expect(lost.onBlocked).not.toHaveBeenCalled();
  });

  it('reports transient deletion failures for the Queue to retry', async () => {
    const failing = createMemoryScriptReviewReportStore({ failDelete: true });
    const first = harness(failing, { items: [await storedItem(failing)] });

    await expect(first.cleanup.runCleanup(packageRecordId)).resolves.toEqual({
      status: 'retryable',
      failure: { cause: expect.any(Error), code: 'REPORT_DELETE_FAILED' },
    });
    expect(first.persistence.recordFailure).toHaveBeenCalledWith('transaction', {
      attemptId,
      failureCode: 'REPORT_DELETE_FAILED',
    });
  });

  it('aborts a delete that outlives its deadline and reports it for the Queue to retry', async () => {
    const test = makeTestRunner();
    const memory = createMemoryScriptReviewReportStore();
    const item = await storedItem(memory);
    let requested!: () => void;
    const deleting = new Promise<void>((resolve) => { requested = resolve; });
    let deleteSignal: AbortSignal | undefined;
    // A delete that never answers, whatever its signal says.
    const store: ScriptReviewReportEraser = {
      head: (pathname) => memory.store.head(pathname),
      delete: (_pathname, options) => {
        deleteSignal = options?.signal;
        requested();
        return new Promise(() => {});
      },
    };
    const { cleanup, persistence } = harness(memory, { items: [item] }, { store, runner: test.runner });

    const result = cleanup.runCleanup(packageRecordId);
    await deleting;
    await test.advance('44999 millis');
    expect(deleteSignal?.aborted).toBe(false);
    await test.advance('1 milli');

    await expect(result).resolves.toEqual({
      status: 'retryable',
      failure: { cause: expect.objectContaining({ _tag: 'ScriptReviewReportDeleteTimedOut' }), code: 'REPORT_DELETE_FAILED' },
    });
    expect(deleteSignal?.aborted).toBe(true);
    expect(persistence.recordFailure).toHaveBeenCalledWith('transaction', {
      attemptId,
      failureCode: 'REPORT_DELETE_FAILED',
    });
    await test.dispose();
  });

  it('retries a delete the store did not confirm', async () => {
    const memory = createMemoryScriptReviewReportStore({ keepDeleted: true });
    const { cleanup } = harness(memory, { items: [await storedItem(memory)] });
    await expect(cleanup.runCleanup(packageRecordId)).resolves.toMatchObject({
      status: 'retryable',
      failure: { code: 'REPORT_DELETE_UNCONFIRMED' },
    });
  });

  it('throws when a settlement write fails, after the other objects settled', async () => {
    const memory = createMemoryScriptReviewReportStore();
    const item = await storedItem(memory);
    const other = await storedItem(memory, laterAttemptId);
    const { cleanup, persistence } = harness(memory, { items: [item, other] });
    const unavailable = new Error('Database unavailable');
    let otherSettled = false;
    persistence.recordDeleted.mockImplementation(async (_transaction, id) => {
      if (id === attemptId) throw unavailable;
      await setImmediate();
      otherSettled = true;
      return true;
    });

    await expect(cleanup.runCleanup(packageRecordId)).rejects.toBe(unavailable);
    expect(otherSettled).toBe(true);
  });
});
