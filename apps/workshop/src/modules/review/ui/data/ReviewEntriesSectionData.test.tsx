/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ReviewEntrySummaryTransportV1 } from '@/modules/review/domain';

import { ReviewEntriesSectionData } from './ReviewEntriesSectionData';

const mocks = vi.hoisted(() => ({
  useReviewSectionPage: vi.fn(),
}));

vi.mock('./use-review-section-page', () => ({
  useReviewSectionPage: mocks.useReviewSectionPage,
}));

function entry(
  overrides: Partial<ReviewEntrySummaryTransportV1>,
): ReviewEntrySummaryTransportV1 {
  return {
    entryId: 'entry_a',
    type: 'worldbook',
    label: '条目甲',
    position: 0,
    enabled: true,
    excludeRecursion: null,
    preventRecursion: null,
    recursionWarning: false,
    ...overrides,
  };
}

function sectionState(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    page: null,
    offset: 0,
    error: undefined,
    isLoading: false,
    canPrevious: false,
    canNext: false,
    onPrevious: vi.fn(),
    onNext: vi.fn(),
    reload: vi.fn(),
    ...overrides,
  };
}

describe('ReviewEntriesSectionData', () => {
  it('renders grouped entries with anchors and recursion warnings, opening the modal on click', () => {
    mocks.useReviewSectionPage.mockReturnValue(sectionState({
      page: {
        kind: 'entries',
        items: [
          entry({ entryId: 'entry_a', type: 'worldbook', label: '条目甲' }),
          entry({
            entryId: 'entry_b',
            type: 'character',
            label: '条目乙',
            recursionWarning: true,
          }),
          entry({
            entryId: 'entry_c',
            type: 'regex',
            label: '条目丙',
            enabled: false,
            excludeRecursion: true,
          }),
        ],
        total: 3,
        nextOffset: null,
      },
    }));
    const onSelectSection = vi.fn();

    render(
      <ReviewEntriesSectionData
        onSelectSection={onSelectSection}
        submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
      />,
    );

    expect(screen.getByText('世界书')).toBeInTheDocument();
    expect(screen.getByText('角色')).toBeInTheDocument();
    expect(screen.getByText('正则脚本')).toBeInTheDocument();

    const rowA = document.getElementById('review-entry-entry_a');
    expect(rowA).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /条目乙/u }));
    expect(onSelectSection).toHaveBeenCalledWith({
      kind: 'entry',
      entryId: 'entry_b',
    });

    expect(screen.getByText('开启递归激活')).toBeInTheDocument();
    expect(screen.getByText('停用')).toBeInTheDocument();
    // entry_c(停用 + excludeRecursion)仍然展示安全态徽章。
    expect(screen.getByText('递归已禁用')).toBeInTheDocument();
  });

  it('degrades with a retry note when the section fails and supports paging', () => {
    const reload = vi.fn();
    const onNext = vi.fn();
    mocks.useReviewSectionPage.mockReturnValue(sectionState({
      page: {
        kind: 'entries',
        items: [entry({})],
        total: 120,
        nextOffset: 100,
      },
      canNext: true,
      onNext,
    }));

    render(
      <ReviewEntriesSectionData
        onSelectSection={vi.fn()}
        submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
      />,
    );

    expect(screen.getByText('已显示至 1 / 120')).toBeInTheDocument();
    const nextButton = screen.getByRole('button', { name: '下一页' });
    expect(nextButton).toBeEnabled();
    fireEvent.click(nextButton);
    expect(onNext).toHaveBeenCalledTimes(1);

    // 失败态:分区只降级,其余分区不受影响。
    mocks.useReviewSectionPage.mockReturnValue(sectionState({
      error: new Error('boom'),
      reload,
    }));
    render(
      <ReviewEntriesSectionData
        onSelectSection={vi.fn()}
        submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
      />,
    );
    expect(screen.getAllByRole('button', { name: '重新读取' }).length)
      .toBeGreaterThan(0);
  });
});
