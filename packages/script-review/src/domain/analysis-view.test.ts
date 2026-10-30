import { describe, expect, it } from 'vitest';

import {
  cleanScriptReviewReport,
  failedAnalysisViewFixture,
  scriptReviewReportFixtureIds,
  scriptReviewSandboxFailureFixture,
  scriptReviewViewTokenFixture as viewToken,
} from '@daoyuan/script-review/testing/report-fixtures';

import {
  scriptReviewAnalysisViewCodec,
  scriptReviewViewToken,
  type ScriptReviewAnalysisView,
  type ScriptReviewAvailableAnalysisView,
} from './analysis-view';
import { scriptReviewBypassedStagesSchema } from './attempt';
import { scriptReviewDecisionRecordSchemaV1 } from './decision-evidence';
import {
  scriptReviewAnalysisApiPath,
  scriptReviewRetryApiPath,
  scriptReviewRetryCommandSchemaV1,
  scriptReviewRetryResponseSchemaV1,
} from './transport';

const { attemptId, submissionId, laterAttemptId } = scriptReviewReportFixtureIds;

/** A failed retry that bypassed webcrack, as an earlier decision recorded it. */
function failedView(overrides: Partial<ScriptReviewAvailableAnalysisView> = {}): ScriptReviewAvailableAnalysisView {
  return failedAnalysisViewFixture({
    attempt: {
      attemptId,
      status: 'failed',
      failure: scriptReviewSandboxFailureFixture,
      origin: { reason: 'retry', bypassedStages: ['deobfuscation'] },
    },
    decisionRecord: {
      shown: { kind: 'attempt', attemptId, status: 'failed', report: 'none' },
      atDecision: { kind: 'attempt', attemptId, status: 'failed' },
      recordedAt: '2026-10-29T00:00:03.000Z',
    },
    ...overrides,
  });
}

describe('Script Review bypassed stages', () => {
  it('accepts each tool stage at most once, in canonical order', () => {
    for (const stages of [[], ['derived_scan'], ['original_scan', 'deobfuscation', 'derived_scan']]) {
      expect(scriptReviewBypassedStagesSchema.safeParse(stages).success).toBe(true);
    }
    for (const stages of [
      ['deobfuscation', 'original_scan'],
      ['original_scan', 'original_scan'],
      ['agent_review'],
      ['precheck'],
    ]) {
      expect(scriptReviewBypassedStagesSchema.safeParse(stages).success).toBe(false);
    }
  });
});

describe('Script Review decision record', () => {
  it('shows a report only for a settled attempt, and always for a completed one', () => {
    const record = (status: string, report: string) => scriptReviewDecisionRecordSchemaV1.safeParse({
      shown: { kind: 'attempt', attemptId, status, report },
      atDecision: { kind: 'no_attempt' },
      recordedAt: '2026-10-29T00:00:03.000Z',
    }).success;
    expect(record('pending', 'none')).toBe(true);
    expect(record('running', 'present')).toBe(false);
    expect(record('completed', 'unavailable')).toBe(true);
    expect(record('completed', 'none')).toBe(false);
    expect(record('failed', 'none')).toBe(true);
    expect(scriptReviewDecisionRecordSchemaV1.safeParse({
      shown: { kind: 'not_shown' },
      atDecision: { kind: 'not_shown' },
      recordedAt: '2026-10-29T00:00:03.000Z',
    }).success).toBe(false);
  });
});

describe('Script Review analysis view v1', () => {
  it('round-trips each view state', () => {
    const views: ScriptReviewAnalysisView[] = [
      { state: 'not_applicable' },
      { state: 'unavailable', viewToken, decisionRecord: null },
      failedView(),
      failedView({
        attempt: { attemptId, status: 'completed', failure: null, origin: { reason: 'initial' } },
        report: { kind: 'present', report: cleanScriptReviewReport() },
        retry: null,
      }),
    ];
    for (const view of views) {
      expect(scriptReviewAnalysisViewCodec.decodeJson(scriptReviewAnalysisViewCodec.encodeJson(view)).data)
        .toEqual(view);
    }
    expect(views.map(scriptReviewViewToken)).toEqual([null, viewToken, viewToken, viewToken]);
    expect(scriptReviewViewToken(null)).toBeNull();
  });

  it('decodes literal v1 bytes, strips unknown fields and rejects other versions', () => {
    const bytes = JSON.stringify({
      schemaVersion: 1,
      data: { state: 'unavailable', viewToken, decisionRecord: null, reportPathname: 'packages/x/report.json' },
    });
    expect(scriptReviewAnalysisViewCodec.decodeJson(bytes).data)
      .toEqual({ state: 'unavailable', viewToken, decisionRecord: null });
    expect(() => scriptReviewAnalysisViewCodec.decodeJson(JSON.stringify({
      schemaVersion: 2,
      data: { state: 'not_applicable' },
    }))).toThrow();
  });

  it('rejects a view whose parts contradict each other', () => {
    const valid = (view: unknown) => scriptReviewAnalysisViewCodec.safeDecode({ schemaVersion: 1, data: view }).success;
    expect(valid(failedView())).toBe(true);
    expect(valid(failedView({ viewToken: 'script_review_view_v1_short' }))).toBe(false);
    expect(valid(failedView({ retry: { afterAttemptId: laterAttemptId, failedStages: [] } }))).toBe(false);
    expect(valid(failedView({
      attempt: { attemptId, status: 'running', failure: null, origin: { reason: 'initial' } },
      report: { kind: 'unavailable' },
      retry: null,
    }))).toBe(false);
    expect(valid(failedView({
      attempt: { attemptId: laterAttemptId, status: 'completed', failure: null, origin: { reason: 'initial' } },
      report: { kind: 'present', report: cleanScriptReviewReport() },
      retry: null,
    }))).toBe(false);
    expect(valid(failedView({ attempt: null, retry: null }))).toBe(true);
    expect(valid(failedView({ attempt: null, report: { kind: 'unavailable' }, retry: null }))).toBe(false);
  });
});

describe('Script Review retry HTTP v1', () => {
  it('serves the analysis and retry resources under the submission', () => {
    expect(scriptReviewAnalysisApiPath(submissionId))
      .toBe(`/workshop/api/review/submissions/${submissionId}/script-review`);
    expect(scriptReviewRetryApiPath(submissionId))
      .toBe(`/workshop/api/review/submissions/${submissionId}/script-review/attempts`);
  });

  it('decodes literal command and response bytes', () => {
    expect(scriptReviewRetryCommandSchemaV1.parse(JSON.parse(`{"schemaVersion":1,"data":{
      "clientRequestId":"${laterAttemptId}","afterAttemptId":"${attemptId}","bypassedStages":[]}}`)))
      .toEqual({ schemaVersion: 1, data: { clientRequestId: laterAttemptId, afterAttemptId: attemptId, bypassedStages: [] } });
    expect(scriptReviewRetryResponseSchemaV1.parse({
      schemaVersion: 1,
      data: { attemptId: laterAttemptId, changed: false, bypassedStages: ['original_scan'] },
    }).data).toEqual({ attemptId: laterAttemptId, changed: false, bypassedStages: ['original_scan'] });
    expect(scriptReviewRetryCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { clientRequestId: 'not-a-uuid', afterAttemptId: attemptId, bypassedStages: [] },
    }).success).toBe(false);
  });
});
