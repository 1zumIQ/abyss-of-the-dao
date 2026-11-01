/** @vitest-environment jsdom */
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { ValidationFindingV1 } from '@daoyuan/rules/findings';

import { ValidationData } from './ValidationData';

const mocks = vi.hoisted(() => ({ useReviewSectionPage: vi.fn() }));
vi.mock('./use-review-section-page', () => ({ useReviewSectionPage: mocks.useReviewSectionPage }));

afterEach(() => { act(() => { setClientLocale('en'); }); });

describe('review validation finding localization', () => {
  it('uses shared localized findings for stored English reports and follows locale changes', () => {
    const diagnostic = 'Private original English diagnostic from stored validation';
    const base: ValidationFindingV1 = {
      source: 'validation', ruleId: 'script.code', ruleVersion: '1', severity: 'warning',
      code: 'script_dynamic_import_unsupported', message: diagnostic,
      locator: { area: 'entries', target: { kind: 'entry', entryId: 'entry_test' }, pointer: '/content',
        textRange: { start: { line: 3, column: 5 }, end: { line: 3, column: 9 } } },
      relatedLocators: [],
    };
    mocks.useReviewSectionPage.mockReturnValue({
      page: { kind: 'validation', items: [base, { ...base, code: 'future_private_code' }, {
        ...base, code: 'submission_schema_invalid', severity: 'error',
        locator: { area: 'package', target: { kind: 'package' }, pointer: '/summary' },
      }], total: 3, nextOffset: null },
      offset: 0, isLoading: false, error: undefined, canPrevious: false,
      onNext: vi.fn(), onPrevious: vi.fn(), reload: vi.fn(),
    });
    render(<LocaleProvider initialLocale="en"><ValidationData submissionId="submission_test" validation={{
      findingCount: 3, rulesetVersion: 'test.v1', evidence: { isStale: false, staleReasons: [] },
      summary: { gate: 'blocked', errorCount: 1, warningCount: 2, infoCount: 0 },
    }} /></LocaleProvider>);

    expect(screen.getByText(/Line 3, column 5:.*not frozen.*@main/u)).toBeInTheDocument();
    expect(screen.getByText(/Enter a work description.*length limit/u)).toBeInTheDocument();
    expect(screen.queryByText(diagnostic)).not.toBeInTheDocument();
    act(() => { setClientLocale('zh'); });
    expect(screen.getByText(/第 3 行第 5 列.*不随本次提交冻结.*@main/u)).toBeInTheDocument();
    expect(screen.getByText(/作品简介.*长度/u)).toBeInTheDocument();
    expect(screen.getByText(/第 3 行第 5 列.*标出的位置.*修正/u)).toBeInTheDocument();
    expect(screen.queryByText(diagnostic)).not.toBeInTheDocument();
    expect(screen.getAllByRole('link').some((link) => link.getAttribute('href')?.includes('entry_test'))).toBe(true);
  });
});
