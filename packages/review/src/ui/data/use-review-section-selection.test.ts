/** @vitest-environment jsdom */

import { LocaleProvider } from '@daoyuan/i18n/react';
import { createElement } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useReviewSectionSelection, type ReviewSectionSelection } from './use-review-section-selection';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const nextSubmissionId = '01890d57-02d8-7cc1-98a1-123456789a02';

function renderSelection(
  initialQuery: ReviewSectionSelection,
  initialSubmissionId = submissionId,
) {
  return renderHook(
    ({ submission, query }) => useReviewSectionSelection(submission, query),
    {
      initialProps: {
        submission: initialSubmissionId,
        query: initialQuery,
      },
    },
  );
}

describe('useReviewSectionSelection', () => {
  it('seeds from the server query and syncs the address bar on select', () => {
    window.history.replaceState(null, '', '/workshop/review/submissions/x');
    const { result } = renderSelection({ kind: 'readme' });
    expect(result.current[0]).toEqual({ kind: 'readme' });

    act(() => {
      result.current[1]({ kind: 'entries', offset: 0 });
    });

    expect(result.current[0]).toEqual({ kind: 'entries', offset: 0 });
    expect(window.location.pathname).toBe(
      `/workshop/review/submissions/${submissionId}`,
    );
    expect(window.location.search).toBe('?section=entries');
  });

  it('keeps the localized submission and its entry state when selecting a section', () => {
    const pathname = `/workshop/zh/review/submissions/${submissionId}`;
    window.history.replaceState({ tab: 'assets' }, '', pathname);
    const { result } = renderHook(() => useReviewSectionSelection(submissionId, null), {
      wrapper: ({ children }) => createElement(LocaleProvider, { initialLocale: 'zh', localeAddress: '/workshop', children }),
    });

    act(() => result.current[1]({ kind: 'readme' }));

    expect(window.location.pathname).toBe(pathname);
    expect(window.location.search).toBe('?section=readme');
    expect(window.history.state).toEqual({ tab: 'assets' });
  });

  it('clears the section and the search string when collapsed', () => {
    const { result } = renderSelection({ kind: 'readme' });

    act(() => {
      result.current[1](null);
    });

    expect(result.current[0]).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('ignores re-selecting the active section entirely', () => {
    const { result } = renderSelection({ kind: 'readme' });
    const before = result.current[0];
    const urlBefore = window.location.href;

    act(() => {
      result.current[1]({ kind: 'readme' });
    });

    expect(result.current[0]).toBe(before);
    expect(window.location.href).toBe(urlBefore);
  });

  it('re-syncs when the server query changes through real navigation', () => {
    const { result, rerender } = renderSelection(null);

    act(() => {
      result.current[1]({ kind: 'readme' });
    });
    expect(result.current[0]).toEqual({ kind: 'readme' });

    rerender({
      submission: submissionId,
      query: { kind: 'entries', offset: 2 },
    });
    expect(result.current[0]).toEqual({ kind: 'entries', offset: 2 });
  });

  it('resets the selection when the submission changes', () => {
    const { result, rerender } = renderSelection({ kind: 'readme' });

    rerender({ submission: nextSubmissionId, query: null });

    expect(result.current[0]).toBeNull();
  });
});
