import { describe, expect, it } from 'vitest';

import { presentScriptReviewFailure } from './failure-presentation';

describe('analysis failure presentation', () => {
  it.each([
    ['SCRIPT_REVIEW_AGENT_SETTINGS_INVALID', /configuration/iu, /配置/u],
    ['SCRIPT_REVIEW_CLASSIFICATION_TIMEOUT', /time/iu, /超时/u],
    ['SCRIPT_REVIEW_CLASSIFIER_UNAVAILABLE', /classification unavailable/iu, /风险分类不可用/u],
    ['SCRIPT_REVIEW_REPORT_WRITE_FAILED', /report/iu, /报告/u],
    ['SCRIPT_REVIEW_JS_X_RAY_PARSE_FAILED', /parse/iu, /解析/u],
    ['SCRIPT_REVIEW_STAGE_BYPASSED', /skipped/iu, /跳过/u],
    ['SCRIPT_REVIEW_AGENT_BUDGET_EXHAUSTED', /budget/iu, /预算/u],
    ['SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE', /target of an in-place replacement/iu, /原位替换的目标条目/u],
    ['SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID', /in-place replacement's patch/iu, /原位替换的补丁/u],
  ] as const)('localizes the known system diagnostic %s', (code, english, chinese) => {
    expect(presentScriptReviewFailure(code, 'en')).toMatch(english);
    expect(presentScriptReviewFailure(code, 'zh')).toMatch(chinese);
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
