import { describe, expect, it } from 'vitest';

import type { ScriptReviewComment } from '@daoyuan/script-review/domain/report';

import {
  buildScriptReviewClassification,
  scriptReviewDerivedViewsValid,
  scriptReviewStageCommentsValid,
  selectScriptReviewFailure,
  type ScriptReviewStageRecord,
} from './settlement';

const scriptA = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001';
const scriptB = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32002';
const scripts = [scriptA, scriptB];

function comment(overrides: Partial<ScriptReviewComment> = {}): ScriptReviewComment {
  return {
    title: 'Remote code loading',
    riskLevel: 'high',
    entryId: scriptA,
    view: { kind: 'original' },
    location: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 12 },
    snippet: 'import(url)',
    explanation: 'Loads a remote module.',
    source: 'js-x-ray',
    evidence: 'demonstrated',
    ...overrides,
  };
}

const succeeded = { outcome: 'succeeded' } as const;
const failedWith = (code: string, retryable: boolean): ScriptReviewStageRecord => ({
  outcome: 'failed',
  failure: { code, retryable, safeMessage: code },
});
const allSucceeded = {
  precheck: succeeded,
  original_scan: succeeded,
  deobfuscation: succeeded,
  derived_scan: succeeded,
  classification: succeeded,
  agent_review: succeeded,
} as const;

describe('Script Review classification', () => {
  it('derives the bypass score from the strongest risk across every script', () => {
    expect(buildScriptReviewClassification({
      questionSetId: 'script-review-risk-v1',
      scripts: [
        { entryId: scriptB, risks: [{ questionId: 'remote_code', probability: 0.1 }] },
        { entryId: scriptA, risks: [{ questionId: 'remote_code', probability: 0.75 }] },
      ],
    }, scripts)).toMatchObject({ bypassScore: 0.25 });
  });

  it('rejects classifications that miss, repeat or add scripts', () => {
    const risks = [{ questionId: 'remote_code', probability: 0 }];
    for (const classified of [[scriptA], [scriptA, scriptA], [scriptA, scriptB, 'entry_other']]) {
      expect(buildScriptReviewClassification({
        questionSetId: 'script-review-risk-v1',
        scripts: classified.map((entryId) => ({ entryId, risks })),
      }, scripts)).toBeNull();
    }
    expect(buildScriptReviewClassification({
      questionSetId: 'script-review-risk-v1',
      scripts: scripts.map((entryId) => ({ entryId, risks: [{ questionId: 'remote_code', probability: 2 }] })),
    }, scripts)).toBeNull();
  });
});

describe('Script Review stage output', () => {
  const derivedViews = [{ entryId: scriptA, derivedViewId: 'webcrack.main' }];
  const derived = { kind: 'derived', derivedViewId: 'webcrack.main' } as const;

  it('accepts distinct derived views of analysed scripts only', () => {
    expect(scriptReviewDerivedViewsValid(derivedViews, scripts)).toBe(true);
    expect(scriptReviewDerivedViewsValid([], scripts)).toBe(false);
    expect(scriptReviewDerivedViewsValid([...derivedViews, ...derivedViews], scripts)).toBe(false);
    expect(scriptReviewDerivedViewsValid([{ entryId: 'entry_other', derivedViewId: 'main' }], scripts)).toBe(false);
    expect(scriptReviewDerivedViewsValid([{ entryId: scriptA, derivedViewId: 'Main View' }], scripts)).toBe(false);
  });

  it('keeps each stage to its own source and examined views', () => {
    const context = { scriptEntryIds: scripts, derivedViews };
    expect(scriptReviewStageCommentsValid('original_scan', [comment()], context)).toBe(true);
    expect(scriptReviewStageCommentsValid('original_scan', [comment({ view: derived })], context)).toBe(false);
    expect(scriptReviewStageCommentsValid('derived_scan', [comment({ view: derived })], context)).toBe(true);
    expect(scriptReviewStageCommentsValid('derived_scan', [comment()], context)).toBe(false);
    expect(scriptReviewStageCommentsValid('derived_scan', [
      comment({ entryId: scriptB, view: derived }),
    ], context)).toBe(false);
    expect(scriptReviewStageCommentsValid('agent_review', [
      comment({ source: 'agent' }),
      comment({ source: 'agent', view: derived }),
    ], context)).toBe(true);
    expect(scriptReviewStageCommentsValid('agent_review', [comment()], context)).toBe(false);
    expect(scriptReviewStageCommentsValid('original_scan', [comment({ entryId: 'entry_other' })], context))
      .toBe(false);
    expect(scriptReviewStageCommentsValid('original_scan', [comment({ snippet: '' })], context)).toBe(false);
  });
});

describe('Script Review failure selection', () => {
  it('settles a complete analysis without a failure', () => {
    expect(selectScriptReviewFailure(allSucceeded, null)).toBeNull();
  });

  it('records the earliest failed stage, retryable only when every failure is', () => {
    expect(selectScriptReviewFailure({
      ...allSucceeded,
      classification: failedWith('SCRIPT_REVIEW_CLASSIFICATION_FAILED', true),
      original_scan: failedWith('SCRIPT_REVIEW_STAGE_UNCONFIGURED', true),
    }, null)).toEqual({
      code: 'SCRIPT_REVIEW_STAGE_UNCONFIGURED',
      stage: 'original_scan',
      retryable: true,
      safeMessage: 'SCRIPT_REVIEW_STAGE_UNCONFIGURED',
    });
    expect(selectScriptReviewFailure({
      ...allSucceeded,
      original_scan: failedWith('SCRIPT_REVIEW_ORIGINAL_SCAN_FAILED', true),
      agent_review: failedWith('SCRIPT_REVIEW_AGENT_REVIEW_OUTPUT_INVALID', false),
    }, null)).toMatchObject({ stage: 'original_scan', retryable: false });
  });

  it('records a missing report first, since only the report shows the other checks', () => {
    expect(selectScriptReviewFailure({
      ...allSucceeded,
      original_scan: failedWith('SCRIPT_REVIEW_ORIGINAL_SCAN_FAILED', true),
    }, { code: 'SCRIPT_REVIEW_REPORT_WRITE_FAILED', retryable: true, safeMessage: 'Not saved' }))
      .toEqual({
        code: 'SCRIPT_REVIEW_REPORT_WRITE_FAILED',
        stage: 'report',
        retryable: true,
        safeMessage: 'Not saved',
      });
  });
});
