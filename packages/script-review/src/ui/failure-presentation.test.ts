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

  it.each(['SCRIPT_REVIEW_FUTURE_FAILURE', 'constructor', '__proto__', 'Private internal diagnostic'])('does not turn unknown diagnostic %s into UI text', (code) => {
    expect(presentScriptReviewFailure(code, 'en')).toMatch(/did not complete/u);
    expect(presentScriptReviewFailure(code, 'zh')).toMatch(/步骤未完成/u);
    expect(presentScriptReviewFailure(code, 'zh')).not.toContain(code);
  });
});
