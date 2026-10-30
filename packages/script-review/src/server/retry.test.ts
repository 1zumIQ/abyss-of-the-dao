import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';

import type {
  AdmitScriptReviewRetryRecord,
  ScriptReviewAttempt,
  ScriptReviewPersistenceResult,
} from './persistence';
import { createScriptReviewRetry, ScriptReviewRequestError } from './retry';

const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac37001';
const otherSubmissionId = '019b1022-8a8e-7a86-96e8-3d458ac37002';
const failedId = '019b1022-8a8e-7a86-96e8-3d458ac37101';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37102';
const snapshotHash = 'b'.repeat(64);

const admin: WorkshopActor = {
  profileId: '019b1022-8a8e-7a86-96e8-3d458ac37201',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: ['admin'],
};
const input = Object.freeze({
  submissionId,
  clientRequestId,
  afterAttemptId: failedId,
  bypassedStages: ['deobfuscation', 'derived_scan'],
} as const);
const request = new Request('https://workshop.example.test/workshop/api/review/submissions/x/script-review/attempts');

function attempt(overrides: Partial<ScriptReviewAttempt>): ScriptReviewAttempt {
  return {
    attemptId: failedId,
    submissionId,
    packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac37003',
    snapshotHash,
    reason: 'initial',
    status: 'failed',
    reviewConfigurationId: 'script-review-v1',
    agentBypassThreshold: 1,
    initiatedByProfileId: null,
    bypassedToolStages: [],
    report: null,
    failure: null,
    createdAt: '2026-10-29T00:00:00.000Z',
    startedAt: null,
    settledAt: '2026-10-29T00:00:01.000Z',
    ...overrides,
  };
}

const admittedRetry = attempt({
  attemptId: clientRequestId,
  reason: 'retry',
  status: 'pending',
  initiatedByProfileId: admin.profileId,
  bypassedToolStages: ['deobfuscation', 'derived_scan'],
  settledAt: null,
});

function harness(options: Readonly<{
  actor?: WorkshopActor;
  after?: ScriptReviewPersistenceResult<ScriptReviewAttempt>;
  admitted?: ScriptReviewPersistenceResult<Readonly<{ changed: boolean; attempt: ScriptReviewAttempt }>>;
  dispatch?: () => Promise<unknown>;
}> = {}) {
  const committed: unknown[] = [];
  const identity: Pick<WorkshopRequestIdentity<string>, 'withMutationActor'> = {
    async withMutationActor(_request, mutation) {
      const actor = options.actor ?? admin;
      const decision = await mutation(actor, 'transaction');
      if (decision.status === 'rollback') throw decision.error;
      committed.push(decision.value);
      return { actor, created: false, lookupKeyRotated: false, result: decision.value };
    },
  };
  const readAttempt = vi.fn(async () => options.after ?? { ok: true as const, value: attempt({}) });
  const admitRetryAttempt = vi.fn(async (_transaction: string, _record: AdmitScriptReviewRetryRecord) => (
    options.admitted ?? { ok: true as const, value: { changed: true, attempt: admittedRetry } }
  ));
  const dispatch = vi.fn(options.dispatch ?? (async () => undefined));
  const retry = createScriptReviewRetry<string>({ persistence: { readAttempt, admitRetryAttempt }, dispatch });
  return { run: () => retry(identity, request, input, {}), admitRetryAttempt, dispatch, committed };
}

describe('Script Review retry', () => {
  it('admits the administrator\'s retry against the failed attempt\'s snapshot and dispatches it', async () => {
    const retry = harness();
    await expect(retry.run()).resolves.toEqual({
      attemptId: clientRequestId,
      changed: true,
      bypassedStages: ['deobfuscation', 'derived_scan'],
    });
    expect(retry.admitRetryAttempt).toHaveBeenCalledExactlyOnceWith('transaction', {
      attemptId: clientRequestId,
      submissionId,
      expectedSnapshotHash: snapshotHash,
      reviewConfigurationId: 'script-review-v1',
      agentBypassThreshold: 1,
      afterAttemptId: failedId,
      initiatedByProfileId: admin.profileId,
      bypassedToolStages: ['deobfuscation', 'derived_scan'],
    });
    expect(retry.dispatch).toHaveBeenCalledExactlyOnceWith(clientRequestId);
  });

  it('lets only an active administrator retry', async () => {
    const actors: WorkshopActor[] = [
      { ...admin, roles: ['moderator'] },
      { ...admin, roles: [] },
      { ...admin, status: 'banned' },
    ];
    for (const actor of actors) {
      const retry = harness({ actor });
      await expect(retry.run()).rejects.toMatchObject({ name: 'WorkshopIdentityError' });
      expect(retry.admitRetryAttempt).not.toHaveBeenCalled();
      expect(retry.dispatch).not.toHaveBeenCalled();
    }
  });

  it('finds the failed attempt only within the submission it names', async () => {
    for (const after of [
      { ok: false, code: 'not_found' } as const,
      { ok: true, value: attempt({ submissionId: otherSubmissionId }) } as const,
    ]) {
      const retry = harness({ after });
      await expect(retry.run()).rejects.toEqual(new ScriptReviewRequestError('SCRIPT_REVIEW_NOT_FOUND'));
      expect(retry.admitRetryAttempt).not.toHaveBeenCalled();
    }
  });

  it('maps a stale or conflicting retry and unverifiable history to their request errors', async () => {
    const cases = [
      ['state_conflict', 'SCRIPT_REVIEW_RETRY_CONFLICT'],
      ['not_found', 'SCRIPT_REVIEW_NOT_FOUND'],
      ['snapshot_mismatch', 'SCRIPT_REVIEW_DATA_INTEGRITY_FAILED'],
      ['data_integrity', 'SCRIPT_REVIEW_DATA_INTEGRITY_FAILED'],
    ] as const;
    for (const [code, requestCode] of cases) {
      const retry = harness({ admitted: { ok: false, code } });
      await expect(retry.run()).rejects.toMatchObject({ name: 'ScriptReviewRequestError', code: requestCode });
      expect(retry.committed).toEqual([]);
      expect(retry.dispatch).not.toHaveBeenCalled();
    }
  });

  it('replays an admitted retry and redrives its dispatch only while it is pending', async () => {
    const replay = harness({ admitted: { ok: true, value: { changed: false, attempt: admittedRetry } } });
    await expect(replay.run()).resolves.toMatchObject({ attemptId: clientRequestId, changed: false });
    expect(replay.dispatch).toHaveBeenCalledExactlyOnceWith(clientRequestId);

    const started = harness({
      admitted: { ok: true, value: { changed: false, attempt: { ...admittedRetry, status: 'running' } } },
    });
    await expect(started.run()).resolves.toMatchObject({ changed: false });
    expect(started.dispatch).not.toHaveBeenCalled();
  });

  it('leaves the outcome unknown when dispatch fails after the retry committed', async () => {
    const outage = new Error('Dispatch claim unavailable');
    const retry = harness({ dispatch: async () => { throw outage; } });
    const failure = retry.run();
    await expect(failure).rejects.toBeInstanceOf(WorkshopMutationOutcomeUnknownError);
    await expect(failure).rejects.toMatchObject({ cause: outage });
    expect(retry.committed).toHaveLength(1);
  });
});
