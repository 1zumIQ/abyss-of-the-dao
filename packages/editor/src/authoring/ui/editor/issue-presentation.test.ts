import { describe, expect, it } from 'vitest';

import type { ValidationFindingV1, ValidationLocatorV1 } from '@daoyuan/rules/findings';

import { validationFindingMessage } from './issue-presentation';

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
  it('identifies the invalid field and how to correct it without raw schema diagnostics', () => {
    const issue = finding({
      area: 'package',
      target: { kind: 'package' },
      pointer: '/summary',
    });
    const message = validationFindingMessage(issue);
    expect(message).toMatch(/description|summary|synopsis/iu);
    expect(message).toMatch(/enter|add|fill|provide|complete|shorten|length|limit|required|characters?/iu);
    expect(message).not.toContain(issue.message);
  });

  it('localizes non-schema rule codes without exposing their diagnostic prose', () => {
    const issue = finding(
      { area: 'package', target: { kind: 'package' }, pointer: '/summary' },
      { code: 'summary_needs_detail', message: '请补充作品简介。' },
    );
    expect(validationFindingMessage(issue, 'en')).not.toContain(issue.message);
    expect(validationFindingMessage(issue, 'zh')).not.toContain(issue.message);
  });
});
