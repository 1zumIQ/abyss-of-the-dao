import { describe, expect, it, vi } from 'vitest';

import {
  createScriptReviewDecisionParticipant,
  deriveScriptReviewDecisionEvidence,
  ScriptReviewDecisionEvidenceError,
  type ScriptReviewDecisionHistory,
} from './decision-participant';
import type { ScriptReviewAttempt } from './persistence';
import { mintScriptReviewViewToken } from './view-token';

const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac34001';
const otherSubmissionId = '019b1022-8a8e-7a86-96e8-3d458ac34002';
const initialId = '019b1022-8a8e-7a86-96e8-3d458ac34101';
const retryId = '019b1022-8a8e-7a86-96e8-3d458ac34102';
const descriptor = Object.freeze({ pathname: 'report.json', sha256: 'c'.repeat(64), byteLength: 512, etag: '"r"' });
const startedAt = '2026-10-29T00:00:01.000Z';

const failedInitial = { attemptId: initialId, status: 'failed', startedAt, report: descriptor } as const;
const runningRetry = { attemptId: retryId, status: 'running', startedAt, report: null } as const;
const history = (attempts: Extract<ScriptReviewDecisionHistory, { kind: 'attempts' }>['attempts']) => (
  { kind: 'attempts', attempts } as const
);
const derive = (viewToken: string | null, from: ScriptReviewDecisionHistory) => (
  deriveScriptReviewDecisionEvidence({ submissionId, viewToken, history: from })
);
const token = (state: Parameters<typeof mintScriptReviewViewToken>[1], forSubmission = submissionId) => (
  mintScriptReviewViewToken(forSubmission, state)
);

describe('Script Review decision evidence', () => {
  it('records unreadable attempts as unavailable, verifying no token against them', () => {
    expect(derive(null, { kind: 'unavailable' })).toEqual({
      kind: 'record',
      shown: { kind: 'not_shown' },
      atDecision: { kind: 'unavailable' },
    });
    for (const viewToken of [token({ kind: 'no_attempt' }), 'not-a-token']) {
      expect(derive(viewToken, { kind: 'unavailable' })).toEqual({
        kind: 'record',
        shown: { kind: 'unavailable' },
        atDecision: { kind: 'unavailable' },
      });
    }
  });

  it('records nothing for a scriptless submission and rejects any view named for it', () => {
    expect(derive(null, { kind: 'scriptless' })).toEqual({ kind: 'accepted' });
    expect(derive(token({ kind: 'no_attempt' }), { kind: 'scriptless' })).toEqual({ kind: 'rejected' });
  });

  it('records a decision made without the view against the latest attempt', () => {
    expect(derive(null, history([]))).toEqual({
      kind: 'record',
      shown: { kind: 'not_shown' },
      atDecision: { kind: 'no_attempt' },
    });
    expect(derive(null, history([failedInitial, runningRetry]))).toEqual({
      kind: 'record',
      shown: { kind: 'not_shown' },
      atDecision: { kind: 'attempt', attemptId: retryId, status: 'running' },
    });
  });

  it('records the view a token names, even after the analysis moved on', () => {
    const shownFailure = { kind: 'attempt', attemptId: initialId, status: 'failed', report: 'present' } as const;
    expect(derive(token(shownFailure), history([failedInitial, runningRetry]))).toEqual({
      kind: 'record',
      shown: shownFailure,
      atDecision: { kind: 'attempt', attemptId: retryId, status: 'running' },
    });
    expect(derive(token({ kind: 'no_attempt' }), history([failedInitial]))).toEqual({
      kind: 'record',
      shown: { kind: 'no_attempt' },
      atDecision: { kind: 'attempt', attemptId: initialId, status: 'failed' },
    });
    expect(derive(token({ kind: 'unavailable' }), history([]))).toEqual({
      kind: 'record',
      shown: { kind: 'unavailable' },
      atDecision: { kind: 'no_attempt' },
    });
  });

  it('rejects a token for a view this submission never offered', () => {
    const attempts = history([failedInitial, runningRetry]);
    // A running retry has saved no report, and another submission's views never match.
    expect(derive(token({ kind: 'attempt', attemptId: retryId, status: 'running', report: 'present' }), attempts))
      .toEqual({ kind: 'rejected' });
    expect(derive(token({ kind: 'attempt', attemptId: retryId, status: 'completed', report: 'present' }), attempts))
      .toEqual({ kind: 'rejected' });
    expect(derive(token({ kind: 'no_attempt' }, otherSubmissionId), attempts)).toEqual({ kind: 'rejected' });
    expect(derive('script_review_view_v1_malformed', attempts)).toEqual({ kind: 'rejected' });
  });
});

describe('Script Review decision participant', () => {
  const subject = Object.freeze({
    decisionId: '019b1022-8a8e-7a86-96e8-3d458ac34201',
    submissionId,
    packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac34202',
    snapshotHash: 'b'.repeat(64),
    viewToken: null,
  });

  function participant(options: Readonly<{
    attempts?: readonly Partial<ScriptReviewAttempt>[] | 'data_integrity';
    scripts?: readonly string[] | 'data_integrity';
  }> = {}) {
    const listSubmissionAttempts = vi.fn(async () => options.attempts === 'data_integrity'
      ? { ok: false as const, code: 'data_integrity' as const }
      : { ok: true as const, value: (options.attempts ?? []) as readonly ScriptReviewAttempt[] });
    const readSubmissionScriptEntryIds = vi.fn(async () => options.scripts === 'data_integrity'
      ? { ok: false as const, code: 'data_integrity' as const }
      : { ok: true as const, value: options.scripts ?? ['entry_019b1022-8a8e-7a86-96e8-3d458ac34301'] });
    const insertDecisionEvidence = vi.fn(async () => ({ ok: true as const, value: {} as never }));
    const join = createScriptReviewDecisionParticipant<string>({
      attempts: { listSubmissionAttempts, readSubmissionScriptEntryIds },
      evidence: { insertDecisionEvidence },
    });
    return { join, insertDecisionEvidence, readSubmissionScriptEntryIds };
  }

  it('records the evidence in the decision transaction', async () => {
    const { join, insertDecisionEvidence } = participant({ attempts: [failedInitial] });
    await expect(join('transaction', subject)).resolves.toBe('accepted');
    expect(insertDecisionEvidence).toHaveBeenCalledExactlyOnceWith('transaction', {
      decisionId: subject.decisionId,
      submissionId,
      packageRecordId: subject.packageRecordId,
      shown: { kind: 'not_shown' },
      atDecision: { kind: 'attempt', attemptId: initialId, status: 'failed' },
    });
  });

  it('checks scripts against the decided snapshot only when no attempt exists', async () => {
    const scriptless = participant({ scripts: [] });
    await expect(scriptless.join('transaction', subject)).resolves.toBe('accepted');
    expect(scriptless.insertDecisionEvidence).not.toHaveBeenCalled();
    expect(scriptless.readSubmissionScriptEntryIds).toHaveBeenCalledWith('transaction', {
      submissionId,
      expectedSnapshotHash: subject.snapshotHash,
    });
    await expect(scriptless.join('transaction', { ...subject, viewToken: token({ kind: 'no_attempt' }) }))
      .resolves.toBe('rejected');

    const unadmitted = participant();
    await expect(unadmitted.join('transaction', subject)).resolves.toBe('accepted');
    expect(unadmitted.insertDecisionEvidence).toHaveBeenCalledWith('transaction', expect.objectContaining({
      atDecision: { kind: 'no_attempt' },
    }));
  });

  it('writes nothing for a rejected token', async () => {
    const { join, insertDecisionEvidence } = participant({ attempts: [failedInitial] });
    await expect(join('transaction', { ...subject, viewToken: 'forged' })).resolves.toBe('rejected');
    expect(insertDecisionEvidence).not.toHaveBeenCalled();
  });

  it('records unreadable attempts and fails closed on other persistence failures', async () => {
    const unreadable = participant({ attempts: 'data_integrity' });
    await expect(unreadable.join('transaction', subject)).resolves.toBe('accepted');
    expect(unreadable.insertDecisionEvidence).toHaveBeenCalledWith('transaction', expect.objectContaining({
      shown: { kind: 'not_shown' },
      atDecision: { kind: 'unavailable' },
    }));

    await expect(participant({ scripts: 'data_integrity' }).join('transaction', subject))
      .rejects.toBeInstanceOf(ScriptReviewDecisionEvidenceError);
    const failingInsert = participant({ attempts: [failedInitial] });
    failingInsert.insertDecisionEvidence.mockResolvedValueOnce({ ok: false, code: 'data_integrity' } as never);
    await expect(failingInsert.join('transaction', subject)).rejects.toMatchObject({
      name: 'ScriptReviewDecisionEvidenceError',
      code: 'data_integrity',
    });
  });
});
