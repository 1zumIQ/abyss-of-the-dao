import { describe, expect, it } from 'vitest';

import { messages, presentScriptReviewFailure } from './failure-presentation';

describe('analysis failure presentation', () => {
  it.each([
    ['SCRIPT_REVIEW_AGENT_SETTINGS_INVALID', 'configuration'],
    ['SCRIPT_REVIEW_CLASSIFICATION_TIMEOUT', 'timeout'],
    ['SCRIPT_REVIEW_CLASSIFIER_UNAVAILABLE', 'classifier'],
    ['SCRIPT_REVIEW_REPORT_WRITE_FAILED', 'report'],
    ['SCRIPT_REVIEW_JS_X_RAY_PARSE_FAILED', 'parse'],
    ['SCRIPT_REVIEW_STAGE_BYPASSED', 'bypassed'],
    ['SCRIPT_REVIEW_AGENT_BUDGET_EXHAUSTED', 'budget'],
    ['SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE', 'replacementOriginal'],
    ['SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID', 'replacementPatch'],
  ] as const)('localizes the known system diagnostic %s', (code, key) => {
    for (const locale of ['en', 'zh'] as const) {
      expect(presentScriptReviewFailure(code, locale)).toBe(messages[locale][key]);
    }
  });

  it('names a reason for every analysis stage that keeps failing or returns an unusable result', () => {
    const generic = presentScriptReviewFailure('SCRIPT_REVIEW_FUTURE_FAILURE', 'en');
    for (const stage of ['PRECHECK', 'ORIGINAL_SCAN', 'DEOBFUSCATION', 'DERIVED_SCAN', 'CLASSIFICATION', 'AGENT_REVIEW']) {
      expect(presentScriptReviewFailure(`SCRIPT_REVIEW_${stage}_FAILED`, 'en')).not.toBe(generic);
      expect(presentScriptReviewFailure(`SCRIPT_REVIEW_${stage}_OUTPUT_INVALID`, 'en')).not.toBe(generic);
    }
    expect(presentScriptReviewFailure('SCRIPT_REVIEW_CLASSIFICATION_FAILED', 'en')).toMatch(/classification unavailable/iu);
    expect(presentScriptReviewFailure('SCRIPT_REVIEW_PRECHECK_FAILED', 'zh')).toMatch(/无法读取或验证/u);
  });

  it.each(['SCRIPT_REVIEW_FUTURE_FAILURE', 'constructor', '__proto__', 'Private internal diagnostic'])('does not turn unknown diagnostic %s into UI text', (code) => {
    expect(presentScriptReviewFailure(code, 'en')).toMatch(/did not complete/u);
    expect(presentScriptReviewFailure(code, 'zh')).toMatch(/步骤未完成/u);
    expect(presentScriptReviewFailure(code, 'zh')).not.toContain(code);
  });
});
