import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  defer: vi.fn(),
  dispatch: vi.fn(),
  readSubmissionScriptEntryIds: vi.fn(),
  admitInitialAttempt: vi.fn(),
  report: vi.fn(),
  available: vi.fn(),
}));

vi.mock('#workshop/provider/production-access', () => ({
  evaluateWorkshopScriptReviewAvailability: mocks.available,
}));

vi.mock('#workshop/provider/request-lifecycle', () => ({
  deferWorkshopTask: mocks.defer,
}));

vi.mock('@/platform/database', () => ({
  withWorkshopDb: async (operation: (database: {
    transaction: <Result>(
      callback: (transaction: object) => Promise<Result>,
    ) => Promise<Result>;
  }) => Promise<unknown>) => operation({
    transaction: callback => callback({}),
  }),
}));

vi.mock('@/platform/workflow-dispatch/runtime', () => ({
  getWorkshopWorkflowDispatchService: () => ({ dispatch: mocks.dispatch }),
}));

vi.mock('@daoyuan/script-review/server/drizzle-persistence', () => ({
  createDrizzleScriptReviewAttemptPersistence: () => ({
    readSubmissionScriptEntryIds: mocks.readSubmissionScriptEntryIds,
    admitInitialAttempt: mocks.admitInitialAttempt,
  }),
}));

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({
  reportWorkshopFailure: mocks.report,
}));

import { deferWorkshopScriptReviewAdmission } from './admission';

const submission = Object.freeze({
  submissionId: '019b1022-8a8e-7a86-96e8-3d458ac32101',
  snapshotHash: 'a'.repeat(64),
});
const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac32102';

let deferredTask: (() => Promise<void>) | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  deferredTask = undefined;
  mocks.defer.mockImplementation((task: () => Promise<void>) => { deferredTask = task; });
  mocks.available.mockResolvedValue(true);
  mocks.readSubmissionScriptEntryIds.mockResolvedValue({ ok: true, value: ['script'] });
  mocks.admitInitialAttempt.mockResolvedValue({
    ok: true,
    value: { changed: true, attempt: { attemptId, status: 'pending' } },
  });
});

it('admits and dispatches a committed script submission after the response', async () => {
  deferWorkshopScriptReviewAdmission(submission, {});
  expect(mocks.admitInitialAttempt).not.toHaveBeenCalled();

  await deferredTask?.();
  expect(mocks.admitInitialAttempt).toHaveBeenCalledOnce();
  expect(mocks.dispatch).toHaveBeenCalledWith({ kind: 'script_review', attemptId });
  expect(mocks.report).not.toHaveBeenCalled();
});

it('reports each failed phase with its known outcome instead of throwing', async () => {
  mocks.readSubmissionScriptEntryIds.mockResolvedValueOnce({ ok: false, code: 'data_integrity' });
  deferWorkshopScriptReviewAdmission(submission, {});
  await deferredTask?.();
  expect(mocks.dispatch).not.toHaveBeenCalled();

  mocks.dispatch.mockRejectedValueOnce(new Error('Dispatch claim unavailable'));
  deferWorkshopScriptReviewAdmission(submission, {});
  await deferredTask?.();

  mocks.defer.mockImplementation(() => {
    throw new Error('Request lifetime unavailable');
  });
  expect(() => deferWorkshopScriptReviewAdmission(submission, {})).not.toThrow();

  expect(mocks.report.mock.calls.map(([, context]) => [context.outcome, context.errorProjection]))
    .toEqual([
      ['not_submitted', { kind: 'ScriptReviewAdmissionError', code: 'data_integrity', phase: 'admission' }],
      ['committed', { kind: 'UnknownFailure', phase: 'dispatch' }],
      ['not_submitted', { kind: 'UnknownFailure', phase: 'handoff' }],
    ]);
  expect(mocks.report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
    subsystem: 'script_review',
    workItemId: submission.submissionId,
  }));
  // A failed dispatch follows a committed attempt, which its record names.
  expect(mocks.report.mock.calls[1]?.[1]).toMatchObject({ actionId: attemptId });
});

it('admits nothing while Script Review is unavailable', async () => {
  mocks.available.mockResolvedValue(false);
  deferWorkshopScriptReviewAdmission(submission, {});
  await deferredTask?.();

  expect(mocks.readSubmissionScriptEntryIds).not.toHaveBeenCalled();
  expect(mocks.admitInitialAttempt).not.toHaveBeenCalled();
  expect(mocks.dispatch).not.toHaveBeenCalled();
  expect(mocks.report).not.toHaveBeenCalled();
});
