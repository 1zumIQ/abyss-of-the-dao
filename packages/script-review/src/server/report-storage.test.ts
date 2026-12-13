import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { scriptReviewReportFixtureIds } from '@daoyuan/script-review/testing/report-fixtures';

import {
  createMemoryScriptReviewReportStore,
  failedScriptReviewReport,
  LostWriteResponseError,
} from './__fixtures__/test-fixtures';
import type { ScriptReviewReportDescriptor } from './persistence';
import {
  deleteScriptReviewReport,
  readScriptReviewReport,
  ScriptReviewReportDeleteUnconfirmedError,
  ScriptReviewReportIntegrityError,
  ScriptReviewReportTooLargeError,
  writeScriptReviewReport,
} from './report-storage';
import { runPromise } from '@daoyuan/effect-kit/run';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac30002';
const { attemptId, submissionId, snapshotHash } = scriptReviewReportFixtureIds;

type DeleteInput = Parameters<typeof deleteScriptReviewReport>[1];

function failedAttempt(report: ScriptReviewReportDescriptor) {
  return {
    attemptId,
    submissionId,
    packageRecordId,
    snapshotHash,
    status: 'failed',
    reviewConfigurationId: 'script-review-v1',
    agentBypassThreshold: 1,
    report,
  } as const;
}

describe('Script Review report storage', () => {
  it('stores canonical report bytes once and reads them back verified', async () => {
    const { store, objects } = createMemoryScriptReviewReportStore();
    const descriptor = await runPromise(writeScriptReviewReport(store, {
      packageRecordId,
      report: failedScriptReviewReport(),
    }));
    expect(descriptor.pathname).toBe(
      `packages/${packageRecordId}/submissions/${submissionId}/script-review/${attemptId}/report.json`,
    );
    const stored = objects.get(descriptor.pathname)!;
    expect(descriptor.byteLength).toBe(stored.bytes.byteLength);
    expect(descriptor.sha256).toBe(createHash('sha256').update(stored.bytes).digest('hex'));

    await expect(runPromise(readScriptReviewReport(store, failedAttempt(descriptor))))
      .resolves.toEqual(failedScriptReviewReport());
  });

  it('accepts only the identical object after a lost write response', async () => {
    const lossy = createMemoryScriptReviewReportStore({ loseWriteResponse: true });
    await expect(runPromise(writeScriptReviewReport(lossy.store, { packageRecordId, report: failedScriptReviewReport() })))
      .rejects.toBeInstanceOf(LostWriteResponseError);
    const { store, objects } = createMemoryScriptReviewReportStore();
    for (const [pathname, object] of lossy.objects) objects.set(pathname, object);

    const replayed = await runPromise(writeScriptReviewReport(store, { packageRecordId, report: failedScriptReviewReport() }));
    expect(replayed.etag).toBe(objects.get(replayed.pathname)!.etag);
    await expect(runPromise(writeScriptReviewReport(store, {
      packageRecordId,
      report: failedScriptReviewReport({ agent: { kind: 'not_run', reason: 'Different evidence' } }),
    }))).rejects.toBeInstanceOf(ScriptReviewReportIntegrityError);
  });

  it.each([
    ['snapshot hash', { snapshotHash: 'f'.repeat(64) }],
    ['bypass threshold', { agentBypassThreshold: 0.5 }],
    ['status', { status: 'completed' }],
  ] as const)('rejects a report whose %s does not match its attempt', async (_field, attempt) => {
    const { store } = createMemoryScriptReviewReportStore();
    const descriptor = await runPromise(writeScriptReviewReport(store, { packageRecordId, report: failedScriptReviewReport() }));
    await expect(runPromise(readScriptReviewReport(store, { ...failedAttempt(descriptor), ...attempt })))
      .rejects.toBeInstanceOf(ScriptReviewReportIntegrityError);
  });

  it('rejects tampered report bytes', async () => {
    const { store, objects } = createMemoryScriptReviewReportStore();
    const descriptor = await runPromise(writeScriptReviewReport(store, { packageRecordId, report: failedScriptReviewReport() }));
    const stored = objects.get(descriptor.pathname)!;
    const tampered = Buffer.from(stored.bytes.toString('utf8').replace('Sandbox', 'Sandbax'), 'utf8');
    objects.set(descriptor.pathname, { ...stored, bytes: tampered });
    await expect(runPromise(readScriptReviewReport(store, failedAttempt(descriptor))))
      .rejects.toBeInstanceOf(ScriptReviewReportIntegrityError);
  });

  it('refuses a report beyond its stored byte limit', async () => {
    const { store, objects } = createMemoryScriptReviewReportStore();
    const scripts = Array.from({ length: 2_000 }, (_, index) => ({
      entryId: `entry_019b1022-8a8e-7a86-96e8-${index.toString(16).padStart(12, '0')}`,
      risks: Array.from({ length: 32 }, (_, question) => ({
        questionId: `publishing_risk_${question}`,
        probability: 0.5,
      })),
    }));
    const report = failedScriptReviewReport();
    await expect(runPromise(writeScriptReviewReport(store, {
      packageRecordId,
      report: {
        ...report,
        stages: { ...report.stages, classification: { outcome: 'succeeded' } },
        classification: { questionSetId: 'script-review-risk-v1', scripts, bypassScore: 0.5 },
      },
    }))).rejects.toBeInstanceOf(ScriptReviewReportTooLargeError);
    expect(objects.size).toBe(0);
  });

  it('deletes exactly the recorded report object, once', async () => {
    const { store, objects } = createMemoryScriptReviewReportStore();
    const report = await runPromise(writeScriptReviewReport(store, { packageRecordId, report: failedScriptReviewReport() }));
    const input = { packageRecordId, attemptId, submissionId, report } as const;

    await runPromise(deleteScriptReviewReport(store, input));
    expect(objects.has(report.pathname)).toBe(false);
    await expect(runPromise(deleteScriptReviewReport(store, input))).resolves.toBeUndefined();
  });

  it.each<[string, (report: ScriptReviewReportDescriptor) => Partial<DeleteInput>]>([
    ['a replaced ETag', (report) => ({ report: { ...report, etag: '"another-object"' } })],
    ['a replaced byte length', (report) => ({ report: { ...report, byteLength: report.byteLength + 1 } })],
    ['another package', () => ({ packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac30999' })],
  ])('never deletes an object its attempt did not record (%s)', async (_case, change) => {
    const { store, objects } = createMemoryScriptReviewReportStore();
    const report = await runPromise(writeScriptReviewReport(store, { packageRecordId, report: failedScriptReviewReport() }));

    await expect(runPromise(deleteScriptReviewReport(store, {
      packageRecordId,
      attemptId,
      submissionId,
      report,
      ...change(report),
    }))).rejects.toBeInstanceOf(ScriptReviewReportIntegrityError);
    expect(objects.has(report.pathname)).toBe(true);
  });

  it('reports a delete that left the object in place', async () => {
    const { store } = createMemoryScriptReviewReportStore({ keepDeleted: true });
    const report = await runPromise(writeScriptReviewReport(store, { packageRecordId, report: failedScriptReviewReport() }));
    await expect(runPromise(deleteScriptReviewReport(store, { packageRecordId, attemptId, submissionId, report })))
      .rejects.toBeInstanceOf(ScriptReviewReportDeleteUnconfirmedError);
  });
});
