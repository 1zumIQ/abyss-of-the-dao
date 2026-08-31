import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  ValidationReport,
  type ValidationReportProps,
} from './ValidationReport';

vi.mock('next/link', () => ({
  default: ({ children, prefetch: _prefetch, scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    scroll?: boolean;
  }) => (
    <a
      data-next-link=""
      {...scroll === false ? { 'data-scroll-off': '' } : {}}
      {...props}
    >
      {children}
    </a>
  ),
}));

function renderReport(
  evidence: ValidationReportProps['validation']['evidence'],
): string {
  return renderToStaticMarkup(
    <ValidationReport
      onSelectSection={() => {}}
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

    expect(markup).toContain('报告保存提交时的校验结果');
    expect(markup).toContain('批准与发布前会按当前规则集与目录复查动态条件');
    expect(markup).toContain('不会改写此报告');
    expect(markup).not.toContain('按当时的规则再复检');
    expect(markup).not.toContain('提交后已有变化');
  });

  it('explains stale evidence without promising a report rewrite', () => {
    const markup = renderReport({
      isStale: true,
      staleReasons: ['ruleset_changed', 'catalog_changed'],
    });

    expect(markup).toContain('提交后已有变化');
    expect(markup).toContain('提交后校验规则已更新、依赖目录已更新,报告保存提交时的校验结果');
    expect(markup).toContain('不会改写此报告');
    expect(markup).not.toContain('最终以批准时的复检为准');
  });

  it('uses client navigation without scroll reset when opening a section so the decision draft stays mounted', () => {
    const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
    const markup = renderToStaticMarkup(
      <ValidationReport
        onSelectSection={() => {}}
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
    expect(markup).toContain('data-scroll-off=""');
    expect(markup).toContain(
      `href="/workshop/review/submissions/${submissionId}?section=validation"`,
    );
  });

  it('shows installability code, message, entry locator, and rule identity', () => {
    const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab6';
    const markup = renderToStaticMarkup(
      <ValidationReport
        onSelectSection={() => {}}
        submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
        validation={{
          rulesetVersion: '2026-09-01.v1',
          summary: {
            errorCount: 1,
            warningCount: 0,
            infoCount: 0,
            gate: 'blocked',
          },
          findingCount: 1,
          evidence: { isStale: false, staleReasons: [] },
        }}
        findings={{
          kind: 'validation',
          total: 1,
          nextOffset: null,
          items: [{
            source: 'validation',
            ruleId: 'tavern.installability',
            ruleVersion: '1',
            code: 'worldbook_match_whole_words_unsupported',
            severity: 'error',
            message: '当前 Tavern 安装接口不能保留“全词匹配”设置。',
            locator: {
              area: 'entries',
              target: { kind: 'entry', entryId },
              pointer: '/content/worldbook/extensions/match_whole_words',
            },
            relatedLocators: [],
          }],
        }}
      />,
    );

    expect(markup).toContain('worldbook_match_whole_words_unsupported');
    expect(markup).toContain('当前 Tavern 安装接口不能保留“全词匹配”设置。');
    expect(markup).toContain(entryId);
    expect(markup).toContain('tavern.installability');
  });
});
