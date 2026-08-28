/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewSubmissionData } from './ReviewSubmissionData';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const nextSubmissionId = '01890d57-02d8-7cc1-98a1-123456789a02';
const mutationToken = `review_cas_v1_${'a'.repeat(43)}`;

const mocks = vi.hoisted(() => ({
  detailState: {
    data: undefined as unknown,
    error: undefined as unknown,
    isLoading: false,
    mutate: vi.fn(),
  },
  diffState: {
    data: undefined as unknown,
    error: undefined as unknown,
    isLoading: false,
    mutate: vi.fn(),
  },
  notFound: vi.fn(),
  publicationState: {
    data: undefined as unknown,
    error: undefined as unknown,
    isLoading: false,
    mutate: vi.fn(),
  },
  sectionState: {
    data: undefined as unknown,
    error: undefined as unknown,
    isLoading: false,
    mutate: vi.fn(),
  },
}));

vi.mock('next/link', () => ({
  default: ({ children, prefetch: _prefetch, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
  }) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('@/modules/review/ui/display/PublicationStatus', () => ({
  PublicationStatus: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));
vi.mock('@/modules/review/ui/display/ResolutionEvidence', () => ({
  ResolutionEvidence: () => <div>resolution</div>,
}));
vi.mock('@/modules/review/ui/display/ReviewDecision', () => ({
  ReviewDecision: () => <div>decision</div>,
}));
vi.mock('@/modules/review/ui/display/ReviewDiffSummary', () => ({
  ReviewDiffSummary: () => <div>diff</div>,
}));
vi.mock('@/modules/review/ui/display/SubmissionContent', () => ({
  SubmissionContent: () => <div>content</div>,
}));
vi.mock('@/modules/review/ui/display/SubmissionSummary', () => ({
  SubmissionSummary: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));
vi.mock('@/modules/review/ui/display/ValidationReport', () => ({
  ValidationReport: () => <div>validation</div>,
}));
vi.mock('@/modules/review/ui/review-notice', () => ({
  ReviewNotice: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/modules/review/ui/review-page', () => ({
  ReviewPage: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock('@/modules/shell/static-ui/StatePanel', () => ({
  StatePanel: () => <div>loading detail</div>,
}));
vi.mock('./hooks', () => ({
  useReviewPublication: () => mocks.publicationState,
  useReviewSubmission: () => mocks.detailState,
  useReviewSubmissionDiff: () => mocks.diffState,
  useReviewSubmissionSection: () => mocks.sectionState,
}));

function detail(id = submissionId) {
  return {
    submission: {
      submissionId: id,
      packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      displayName: 'Snow',
      version: '1.0.0',
    },
    decision: null,
    mutationToken,
    locatorOptions: {
      entries: [],
      assets: [],
      styles: [],
      relations: { dependency: [], conflict: [] },
    },
    validation: {},
    resolution: {},
    diff: {},
    contentSummary: {},
  };
}

beforeEach(() => {
  mocks.diffState.mutate.mockReset();
  mocks.diffState.data = undefined;
  mocks.diffState.error = undefined;
  mocks.diffState.isLoading = false;
  mocks.detailState.mutate.mockReset();
  mocks.detailState.data = detail();
  mocks.detailState.error = undefined;
  mocks.detailState.isLoading = false;
  mocks.sectionState.mutate.mockReset();
  mocks.sectionState.data = undefined;
  mocks.sectionState.error = undefined;
  mocks.sectionState.isLoading = false;
  mocks.publicationState.mutate.mockReset();
  mocks.publicationState.data = undefined;
  mocks.publicationState.error = undefined;
  mocks.publicationState.isLoading = false;
});

describe('ReviewSubmissionData section loading', () => {
  it('keeps the decision draft mounted while a newly selected section loads', () => {
    const view = render(
      <ReviewSubmissionData
        initialSectionQuery={null}
        submissionId={submissionId}
      />,
    );
    const reason = screen.getByRole('textbox', { name: '整版驳回原因' });
    fireEvent.change(reason, { target: { value: '保留这份未提交原因' } });

    mocks.detailState.isLoading = true;
    view.rerender(
      <ReviewSubmissionData
        initialSectionQuery={null}
        submissionId={submissionId}
      />,
    );
    expect(screen.getByRole('textbox', { name: '整版驳回原因' }))
      .toHaveValue('保留这份未提交原因');

    mocks.detailState.isLoading = false;
    mocks.sectionState.isLoading = true;
    view.rerender(
      <ReviewSubmissionData
        initialSectionQuery={{ kind: 'package' }}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByText('正在读取所选审核区段…')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '整版驳回原因' }))
      .toHaveValue('保留这份未提交原因');

    mocks.sectionState.error = new Error('section unavailable');
    mocks.sectionState.isLoading = false;
    view.rerender(
      <ReviewSubmissionData
        initialSectionQuery={{ kind: 'package' }}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByText('所选审核区段暂时不可用')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '整版驳回原因' }))
      .toHaveValue('保留这份未提交原因');
    fireEvent.click(screen.getByRole('button', {
      name: '重新读取所选审核区段',
    }));
    expect(mocks.sectionState.mutate).toHaveBeenCalledTimes(1);

    mocks.sectionState.data = {
      kind: 'package',
      package: {},
      summary: {},
    };
    mocks.sectionState.error = undefined;
    mocks.sectionState.isLoading = false;
    view.rerender(
      <ReviewSubmissionData
        initialSectionQuery={{ kind: 'package' }}
        submissionId={submissionId}
      />,
    );

    expect(screen.queryByText('正在读取所选审核区段…'))
      .not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '整版驳回原因' }))
      .toHaveValue('保留这份未提交原因');

    mocks.detailState.data = detail(nextSubmissionId);
    view.rerender(
      <ReviewSubmissionData
        initialSectionQuery={null}
        submissionId={nextSubmissionId}
      />,
    );
    expect(screen.getByRole('textbox', { name: '整版驳回原因' }))
      .toHaveValue('');
  });
});
