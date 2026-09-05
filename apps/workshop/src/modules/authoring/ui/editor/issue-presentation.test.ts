import { describe, expect, it } from 'vitest';

import type { ValidationFindingV1, ValidationLocatorV1 } from '@/modules/content/domain';

import { locatorLinkLabel, validationFindingMessage } from './issue-presentation';

function finding(
  locator: ValidationLocatorV1,
  overrides: Partial<ValidationFindingV1> = {},
): ValidationFindingV1 {
  return {
    source: 'validation',
    ruleId: 'submission.schema',
    ruleVersion: '1',
    code: 'submission_schema_invalid',
    severity: 'error',
    message: 'Too small: expected string to have >=1 characters',
    locator,
    relatedLocators: [],
    ...overrides,
  };
}

describe('validationFindingMessage', () => {
  it('labels missing dependency navigation as the owning relations section', () => {
    expect(locatorLinkLabel({
      area: 'package',
      target: { kind: 'package' },
      pointer: '/dependencies',
    })).toBe('依赖与冲突 · 依赖');
  });

  it('turns package schema diagnostics into task-oriented copy', () => {
    expect(validationFindingMessage(finding({
      area: 'package',
      target: { kind: 'package' },
      pointer: '/summary',
    }))).toBe('请填写作品简介，并确认长度符合要求。');
  });

  it('uses the locator area for nested schema diagnostics', () => {
    expect(validationFindingMessage(finding({
      area: 'entries',
      target: { kind: 'entry', entryId: 'entry_intro' },
      pointer: '/content',
    }))).toBe('这个条目的内容不完整，请检查必填项和格式。');
  });

  it('preserves authored messages from non-schema rules', () => {
    expect(validationFindingMessage(finding(
      { area: 'package', target: { kind: 'package' }, pointer: '/summary' },
      { code: 'summary_needs_detail', message: '请补充作品简介。' },
    ))).toBe('请补充作品简介。');
  });
});
