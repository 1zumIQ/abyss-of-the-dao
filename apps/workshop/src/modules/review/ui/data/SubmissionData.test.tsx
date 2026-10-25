/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SubmissionData } from './SubmissionData';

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
  PublicationStatus: ({ children }: { children?: ReactNode }) => <section>publication{children}</section>,
}));
vi.mock('@/modules/review/ui/display/RelationsPanel', () => ({
  RelationsPanel: () => <div>relations</div>,
}));
vi.mock('@/modules/review/ui/display/ResolutionEvidence', () => ({
  ResolutionEvidence: () => <div>resolution</div>,
}));
vi.mock('@/modules/review/ui/display/DecisionResult', () => ({
  DecisionResult: () => <div>decision</div>,
}));
vi.mock('@/modules/review/ui/display/DiffSummary', () => ({
  DiffSummary: () => <div>diff</div>,
}));
vi.mock('@/modules/review/ui/display/Hero', () => ({
  Hero: () => <header>hero</header>,
}));
vi.mock('@/modules/review/ui/display/IndexNav', () => ({
  IndexNav: () => <nav>index nav</nav>,
}));
vi.mock('@/modules/review/ui/review-page', () => ({
  ReviewPage: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock('./AssetsSectionData', () => ({
  AssetsSectionData: () => <section>assets</section>,
}));
vi.mock('./DiffData', () => ({
  DiffData: () => <section>diff</section>,
}));
vi.mock('./EntriesSectionData', () => ({
  EntriesSectionData: () => <section>entries</section>,
}));
vi.mock('./OpeningPresetsSectionData', () => ({
  OpeningPresetsSectionData: () => <section>presets</section>,
}));
vi.mock('./ReadmeSectionData', () => ({
  ReadmeSectionData: () => <section>readme</section>,
}));
vi.mock('./StylesSectionData', () => ({
  StylesSectionData: () => <section>styles</section>,
}));
vi.mock('./ValidationData', () => ({
  ValidationData: () => <section>validation</section>,
}));
vi.mock(import('./SubmissionModalData'), async (importOriginal) => ({
  ...await importOriginal(),
  SubmissionModalData: (
    { target }: { target: unknown },
  ) => <div>modal:{JSON.stringify(target) ?? 'null'}</div>,
}));
vi.mock('./hooks', () => ({
  useReviewPublication: () => mocks.publicationState,
  useReviewSubmission: () => mocks.detailState,
  useReviewSubmissionSection: () => mocks.sectionState,
}));

function detail(id = submissionId) {
  return {
    submission: {
      submissionId: id,
      packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      displayName: 'Snow',
      version: '1.0.0',
      owner: { kind: 'official' as const },
      submittedAt: '2026-09-15T12:00:00.000Z',
      packageType: 'mod' as const,
    },
    decision: null,
    mutationToken,
    locatorOptions: {
      entries: [],
      assets: [],
      styles: [],
      relations: { dependency: [], conflict: [] },
    },
    validation: { findingCount: 0 },
    resolution: {},
    diff: {
      isInitialRelease: true,
      currentPackage: {},
      baselinePackage: null,
      summary: {
        packageFieldChanges: 0,
        relationChanges: 0,
        entryChanges: 0,
        assetChanges: 0,
        textFileChanges: 0,
      },
    },
    contentSummary: {
      dependencyCount: 0,
      conflictCount: 0,
      entryCount: 1,
      styleCount: 1,
      assetCount: 1,
      hasReadme: true,
      openingPresetCount: 1,
    },
  };
}

beforeEach(() => {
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

describe('SubmissionData', () => {
  it('withdraws mismatched publication data and retries only publication status', () => {
    const submissionDetail = detail();
    mocks.detailState.data = {
      ...submissionDetail,
      decision: {
        outcome: 'approved',
        releasePublication: { releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a03' },
      },
    };
    mocks.publicationState.data = {
      packageId: submissionDetail.submission.packageId,
      version: '2.0.0',
    };

    render(
      <SubmissionData
        initialSectionQuery={{ kind: 'readme' }}
        submissionId={submissionId}
      />,
    );

    expect(screen.queryByText('decision')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(/REVIEW_DATA_INTEGRITY_FAILED/u)).toBeVisible();
    expect(screen.queryByText(/Diagnostic ID:/u)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(mocks.publicationState.mutate).toHaveBeenCalledOnce();
    expect(mocks.detailState.mutate).not.toHaveBeenCalled();
    expect(mocks.sectionState.mutate).not.toHaveBeenCalled();
  });

  it('keeps content flat and preserves the decision draft across drawer close and busy re-renders', () => {
    const view = render(
      <SubmissionData
        initialSectionQuery={null}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByText('validation')).toBeInTheDocument();
    expect(screen.getByText('diff')).toBeInTheDocument();
    expect(screen.getByText('entries')).toBeInTheDocument();
    expect(screen.getByText('readme')).toBeInTheDocument();
    expect(screen.getByText('styles')).toBeInTheDocument();
    expect(screen.getByText('presets')).toBeInTheDocument();
    expect(screen.getByText('modal:null')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: "Overall rejection reason" }))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Review workspace" }));
    expect(screen.getByRole('dialog', { name: "Review workspace" })).toBeInTheDocument();
    expect(screen.getByText('relations')).toBeInTheDocument();
    expect(screen.getByText('resolution')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Reject and request revisions' }));
    fireEvent.change(screen.getByRole('textbox', { name: "Overall rejection reason" }), {
      target: { value: '保留这份未提交原因' },
    });

    fireEvent.click(screen.getByRole('button', { name: "Close review workspace" }));
    expect(screen.queryByRole('textbox', { name: "Overall rejection reason" }))
      .not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Review workspace" }));
    expect(screen.getByRole('textbox', { name: "Overall rejection reason" }))
      .toHaveValue('保留这份未提交原因');

    mocks.detailState.isLoading = true;
    view.rerender(
      <SubmissionData
        initialSectionQuery={null}
        submissionId={submissionId}
      />,
    );
    expect(screen.getByRole('textbox', { name: "Overall rejection reason" }))
      .toHaveValue('保留这份未提交原因');
  });

  it('opens the detail modal from deep-linked section queries and keeps list queries flat', () => {
    const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a09';
    const view = render(
      <SubmissionData
        initialSectionQuery={{ kind: 'entry', entryId }}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByText(
      `modal:${JSON.stringify({ kind: 'entry', entryId })}`,
    )).toBeInTheDocument();

    view.rerender(
      <SubmissionData
        initialSectionQuery={{ kind: 'readme' }}
        submissionId={submissionId}
      />,
    );
    expect(screen.getByText('modal:null')).toBeInTheDocument();
    expect(screen.getByText('readme')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Review workspace" }));
    fireEvent.click(screen.getByRole('tab', { name: 'Reject and request revisions' }));
    fireEvent.change(screen.getByRole('textbox', { name: "Overall rejection reason" }), {
      target: { value: '下一份提交不应保留' },
    });
    mocks.detailState.data = detail(nextSubmissionId);
    view.rerender(
      <SubmissionData
        initialSectionQuery={null}
        submissionId={nextSubmissionId}
      />,
    );
    expect(screen.queryByRole('textbox', { name: "Overall rejection reason" }))
      .not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Review workspace" }));
    fireEvent.click(screen.getByRole('tab', { name: 'Reject and request revisions' }));
    expect(screen.getByRole('textbox', { name: "Overall rejection reason" }))
      .toHaveValue('');
  });

  it('places validation, changes and approved publication in the aside without duplicating publication in the drawer', () => {
    const submissionDetail = detail();
    mocks.detailState.data = {
      ...submissionDetail,
      decision: {
        outcome: 'approved',
        releasePublication: { releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a03' },
      },
    };
    mocks.publicationState.data = {
      releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a03',
      packageId: submissionDetail.submission.packageId,
      version: submissionDetail.submission.version,
      canRetry: false,
      attempts: [],
    };

    render(
      <SubmissionData
        initialSectionQuery={null}
        submissionId={submissionId}
      />,
    );

    const aside = screen.getByRole('complementary');
    expect(aside).toHaveTextContent(/validation.*diff.*publication/u);
    expect(within(aside).getByRole('link', { name: 'View publication record' }))
      .toBeInTheDocument();
    for (const content of ['assets', 'readme', 'entries', 'styles', 'presets']) {
      expect(screen.getByText(content)).toBeInTheDocument();
      expect(within(aside).queryByText(content)).not.toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Review workspace' }));
    const drawer = screen.getByRole('dialog', { name: 'Review workspace' });
    expect(within(drawer).getByText('relations')).toBeInTheDocument();
    expect(within(drawer).getByText('resolution')).toBeInTheDocument();
    expect(within(drawer).queryByText('publication')).not.toBeInTheDocument();
  });

  it('opens the workspace for relations and feedback deep links', async () => {
    const relationsView = render(
      <SubmissionData
        initialSectionQuery={{ kind: 'relations', offset: 0 }}
        submissionId={submissionId}
      />,
    );
    expect(await screen.findByRole('dialog', { name: "Review workspace" }))
      .toBeInTheDocument();
    expect(screen.getByText('relations')).toBeInTheDocument();
    relationsView.unmount();

    render(
      <SubmissionData
        initialSectionQuery={{ kind: 'feedback', offset: 0 }}
        submissionId={submissionId}
      />,
    );
    expect(await screen.findByRole('dialog', { name: "Review workspace" }))
      .toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Reject and request revisions' }))
      .toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: "Overall rejection reason" }))
      .toBeInTheDocument();
  });
});
