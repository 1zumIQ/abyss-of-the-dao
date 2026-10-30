import { describe, expect, it } from 'vitest';

import { scriptReviewViewTokenSchema } from '@daoyuan/script-review/domain/analysis-view';

import { mintScriptReviewViewToken, scriptReviewViewTokenCandidates } from './view-token';

const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac33001';
const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac33101';
const descriptor = Object.freeze({
  pathname: 'report.json',
  sha256: 'c'.repeat(64),
  byteLength: 512,
  etag: '"report"',
});

describe('Script Review view tokens', () => {
  it('pins the token digest of each view kind', () => {
    // Tokens recorded by one deployment must still match on the next.
    expect(mintScriptReviewViewToken(submissionId, { kind: 'no_attempt' }))
      .toBe('script_review_view_v1_nK-6vQfy0O-rVTjiejrziYafKNtT1EsNcJiybNSlQdY');
    expect(mintScriptReviewViewToken(submissionId, { kind: 'unavailable' }))
      .toBe('script_review_view_v1_Cg_aodbD4h2Sc0C2AQRJ4GvR4UsoPYuvYnrktKMFPTo');
    expect(mintScriptReviewViewToken(submissionId, {
      kind: 'attempt',
      attemptId,
      status: 'completed',
      report: 'present',
    })).toBe('script_review_view_v1_bltmOLvim3AbIXWlJ8Q7VrC9KyulpMGVHOrqE6OaCmk');
  });

  it('mints tokens the browser contract accepts and binds them to their submission', () => {
    const token = mintScriptReviewViewToken(submissionId, { kind: 'no_attempt' });
    expect(scriptReviewViewTokenSchema.safeParse(token).success).toBe(true);
    expect(mintScriptReviewViewToken('019b1022-8a8e-7a86-96e8-3d458ac33002', { kind: 'no_attempt' }))
      .not.toBe(token);
  });

  it('offers every status an attempt could have shown, with the report it could show', () => {
    const shown = (attempt: Parameters<typeof scriptReviewViewTokenCandidates>[1][number]) => (
      [...scriptReviewViewTokenCandidates(submissionId, [attempt]).values()]
    );
    const always = [{ kind: 'no_attempt' }, { kind: 'unavailable' }];
    const state = (status: string, report: string) => ({ kind: 'attempt', attemptId, status, report });

    expect(shown({ attemptId, status: 'pending', startedAt: null, report: null }))
      .toEqual([...always, state('pending', 'none')]);
    expect(shown({ attemptId, status: 'running', startedAt: '2026-10-29T00:00:01.000Z', report: null }))
      .toEqual([...always, state('pending', 'none'), state('running', 'none')]);
    expect(shown({ attemptId, status: 'completed', startedAt: '2026-10-29T00:00:01.000Z', report: descriptor }))
      .toEqual([
        ...always,
        state('pending', 'none'),
        state('running', 'none'),
        state('completed', 'present'),
        state('completed', 'unavailable'),
      ]);
    // A dispatch failure settles a pending attempt that never ran or saved a report.
    expect(shown({ attemptId, status: 'failed', startedAt: null, report: null }))
      .toEqual([...always, state('pending', 'none'), state('failed', 'none')]);
    expect(shown({ attemptId, status: 'failed', startedAt: '2026-10-29T00:00:01.000Z', report: descriptor }))
      .toEqual([
        ...always,
        state('pending', 'none'),
        state('running', 'none'),
        state('failed', 'present'),
        state('failed', 'unavailable'),
      ]);
  });

  it('keys each candidate by the token minted for it', () => {
    const candidates = scriptReviewViewTokenCandidates(submissionId, [
      { attemptId, status: 'completed', startedAt: '2026-10-29T00:00:01.000Z', report: descriptor },
    ]);
    for (const [token, state] of candidates) {
      expect(mintScriptReviewViewToken(submissionId, state)).toBe(token);
    }
  });
});
