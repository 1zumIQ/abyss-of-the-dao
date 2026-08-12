import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  ValidationReport,
  type ValidationReportProps,
} from './ValidationReport';

vi.mock('next/link', () => ({
  default: ({ children, prefetch: _prefetch, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
  }) => (
    <a data-next-link="" {...props}>{children}</a>
  ),
}));

function renderReport(
  evidence: ValidationReportProps['validation']['evidence'],
): string {
  return renderToStaticMarkup(
    <ValidationReport
      submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
      validation={{
        rulesetVersion: 'workshop-v1',
        summary: {
          errorCount: 0,
          warningCount: 0,
          infoCount: 0,
          gate: 'passed',
        },
        findingCount: 0,
        evidence,
      }}
    />,
  );
}

describe('ValidationReport review semantics', () => {
  it('keeps a current submission report fixed and limits later checks to dynamic constraints', () => {
    const markup = renderReport({ isStale: false, staleReasons: [] });

    expect(markup).toContain('报告固定保存提交时规则集与目录得出的结果。');
    expect(markup).toContain(
      '批准时只会复查当前权限、所有者归属、版本唯一性与依赖目录事实；',
    );
    expect(markup).toContain('发布时会再次检查这些动态条件。');
    expect(markup).toContain('不会按新规则集重新运行校验，');
    expect(markup).toContain('也不会替换或改写这份已提交报告。');
    expect(markup).not.toContain('按当时的规则再复检');
    expect(markup).not.toContain('提交后已有变化');
  });

  it('explains stale evidence without promising a new-ruleset rerun or report rewrite', () => {
    const markup = renderReport({
      isStale: true,
      staleReasons: ['ruleset_changed', 'catalog_changed'],
    });

    expect(markup).toContain('提交后已有变化');
    expect(markup).toContain('当前校验规则已更新、依赖目录已更新；');
    expect(markup).toContain(
      '批准时只会复查当前权限、所有者归属、版本唯一性与依赖目录事实；',
    );
    expect(markup).toContain('发布时会再次检查这些动态条件。');
    expect(markup).toContain('不会按新规则集重新运行校验，');
    expect(markup).toContain('也不会替换或改写这份已提交报告。');
    expect(markup).not.toContain('最终以批准时的复检为准');
  });

  it('uses client navigation when opening a section so the decision draft stays mounted', () => {
    const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
    const markup = renderToStaticMarkup(
      <ValidationReport
        submissionId={submissionId}
        validation={{
          rulesetVersion: 'workshop-v1',
          summary: {
            errorCount: 1,
            warningCount: 0,
            infoCount: 0,
            gate: 'blocked',
          },
          findingCount: 1,
          evidence: { isStale: false, staleReasons: [] },
        }}
      />,
    );

    expect(markup).toContain('data-next-link=""');
    expect(markup).toContain(
      `href="/workshop/review/submissions/${submissionId}?section=validation"`,
    );
  });
});
