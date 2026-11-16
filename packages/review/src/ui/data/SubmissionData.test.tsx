/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';

import { SubmissionData } from './SubmissionData';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const nextSubmissionId = '01890d57-02d8-7cc1-98a1-123456789a02';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a09';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a10';
const stylePath = 'styles/theme.css';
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
  sendMutation: vi.fn(),
}));

vi.mock('next/link', () => ({
  default: ({ children, prefetch: _prefetch, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
  }) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({
  notFound: mocks.notFound,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@daoyuan/workshop-client/shell/client-http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-client/shell/client-http')>(),
  sendWorkshopMutation: mocks.sendMutation,
}));
vi.mock('@daoyuan/review/ui/display/PublicationStatus', () => ({
  PublicationStatus: ({ children }: { children?: ReactNode }) => <section>publication{children}</section>,
}));
vi.mock('@daoyuan/review/ui/display/RelationsPanel', () => ({
  RelationsPanel: () => <div id="review-relation-dependency-dlc:daoyuan.core">relations</div>,
}));
vi.mock('@daoyuan/review/ui/display/ResolutionEvidence', () => ({
  ResolutionEvidence: () => <div>resolution</div>,
}));
vi.mock('@daoyuan/review/ui/display/DiffSummary', () => ({
  DiffSummary: () => <div>diff</div>,
}));
vi.mock('@daoyuan/review/ui/display/Hero', () => ({
  Hero: () => <header>hero</header>,
}));
vi.mock('@daoyuan/review/ui/display/IndexNav', () => ({
  IndexNav: () => <nav>index nav</nav>,
}));
vi.mock('./AssetsSectionData', () => ({
  AssetsSectionData: () => <section><button id={`review-asset-${assetId}`}>assets</button></section>,
}));
vi.mock('./DiffData', () => ({
  DiffData: () => <section>diff</section>,
}));
vi.mock('./EntriesSectionData', () => ({
  EntriesSectionData: () => (
    <section><ol><li id={`review-entry-${entryId}`}>entries<button>Inspect entry</button></li></ol></section>
  ),
}));
vi.mock('./OpeningPresetsSectionData', () => ({
  OpeningPresetsSectionData: () => <section>presets</section>,
}));
vi.mock('./ReadmeSectionData', () => ({
  ReadmeSectionData: () => <section><div id="review-file-README.md">readme</div></section>,
}));
vi.mock('./StylesSectionData', () => ({
  StylesSectionData: () => (
    <section><ol><li id={`review-file-${stylePath}`}>styles<button>Inspect style</button></li></ol></section>
  ),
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
  window.history.replaceState(null, '', '/');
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
  mocks.sendMutation.mockReset();
  mocks.notFound.mockReset();
});

function analysisSlot() {
  return {
    section: <section aria-label="Advisory analysis">analysis panel</section>,
    viewToken: 'analysis_view_shown',
    refresh: vi.fn(async () => undefined),
  };
}

function approveFromWorkspace() {
  fireEvent.click(screen.getByRole('button', { name: 'Review workspace' }));
  fireEvent.click(screen.getByRole('button', { name: 'Approve and publish' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm approval' }));
}

describe('SubmissionData', () => {
  it('leads back to the review desk from the submission page', () => {
    render(<SubmissionData initialSectionQuery={null} submissionId={submissionId} />);

    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByRole('link', { name: 'Review desk' }))
      .toHaveAttribute('href', '/workshop/review');
    expect(within(crumbs).getByText('Snow v1.0.0')).toBeVisible();
  });

  it('keeps a missing submission inside the review frame with a way back to the desk', () => {
    mocks.detailState.data = undefined;
    mocks.detailState.error = new WorkshopDataError('http', 'Submission not found', 404, 'SUBMISSION_NOT_FOUND');

    render(<SubmissionData initialSectionQuery={null} submissionId={submissionId} />);

    expect(mocks.notFound).not.toHaveBeenCalled();
    expect(screen.getByRole('navigation', { name: 'Administration navigation' })).toBeVisible();
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
      .getByRole('link', { name: 'Review desk' })).toHaveAttribute('href', '/workshop/review');
    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { name: 'This submission could not be found' })).toBeVisible();
    expect(within(alert).getByRole('link', { name: 'Back to the review desk' }))
      .toHaveAttribute('href', '/workshop/review');
  });

  it('loads the submission in one status inside the review frame', () => {
    mocks.detailState.data = undefined;
    mocks.detailState.isLoading = true;

    render(<SubmissionData initialSectionQuery={null} submissionId={submissionId} />);

    expect(screen.getByRole('navigation', { name: 'Administration navigation' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Review submission' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading submitted content…' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('keeps other read failures inside the review frame with a reload', () => {
    mocks.detailState.data = undefined;
    mocks.detailState.error = new WorkshopDataError('http', 'Unavailable', 503, 'SERVICE_UNAVAILABLE');

    render(<SubmissionData initialSectionQuery={null} submissionId={submissionId} />);

    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible();
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));
    expect(mocks.detailState.mutate).toHaveBeenCalledOnce();
  });

  it('withdraws mismatched publication data and retries only publication status', () => {
    const submissionDetail = detail();
    mocks.detailState.data = {
      ...submissionDetail,
      decision: {
        outcome: 'approved',
        reviewer: { role: 'moderator' },
        decidedAt: '2026-09-15T12:05:00.000Z',
        note: null,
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

    expect(screen.queryByRole('region', { name: 'Review decision' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Diagnostics · copy for support'));
    expect(screen.getByText(/REVIEW_DATA_INTEGRITY_FAILED/u)).toBeVisible();
    expect(screen.queryByText(/Diagnostic ID:/u)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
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

  it('edits and removes precise feedback independently after reopening the workspace', () => {
    render(
      <SubmissionData
        initialSectionQuery={null}
        submissionId={submissionId}
      />,
    );

    const openWorkspace = screen.getByRole('button', { name: 'Review workspace' });
    fireEvent.click(openWorkspace);
    fireEvent.click(screen.getByRole('tab', { name: 'Reject and request revisions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add location issue' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Issue description' }), {
      target: { value: 'First issue' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close review workspace' }));
    expect(screen.queryByRole('textbox', { name: 'Issue description' }))
      .not.toBeInTheDocument();
    fireEvent.click(openWorkspace);
    fireEvent.click(screen.getByRole('button', { name: 'Add location issue' }));

    const descriptions = screen.getAllByRole('textbox', { name: 'Issue description' });
    expect(descriptions).toHaveLength(2);
    fireEvent.change(descriptions[1]!, { target: { value: 'Second issue' } });
    expect(descriptions[0]).toHaveValue('First issue');
    fireEvent.change(descriptions[0]!, { target: { value: 'Updated first issue' } });
    expect(descriptions[1]).toHaveValue('Second issue');

    fireEvent.click(screen.getByRole('button', { name: 'Remove issue 1' }));
    expect(screen.getByRole('textbox', { name: 'Issue description' }))
      .toHaveValue('Second issue');
    fireEvent.click(screen.getByRole('button', { name: 'Remove issue 1' }));
    expect(screen.queryByRole('textbox', { name: 'Issue description' }))
      .not.toBeInTheDocument();
  });

  it('places validation, changes and approved publication in the aside without duplicating publication in the drawer', () => {
    const submissionDetail = detail();
    mocks.detailState.data = {
      ...submissionDetail,
      decision: {
        outcome: 'approved',
        reviewer: { role: 'moderator' },
        decidedAt: '2026-09-15T12:05:00.000Z',
        note: null,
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

  it.each([
    ['before a decision', null],
    ['after a decision', {
      outcome: 'rejected',
      reviewer: { role: 'moderator' },
      decidedAt: '2026-09-15T12:05:00.000Z',
      reason: 'Revise the submitted content.',
      feedbackCount: 0,
    }],
  ])('renders the analysis section in the review workspace %s', (_name, decision) => {
    mocks.detailState.data = { ...detail(), decision };
    render(<SubmissionData analysis={analysisSlot()} initialSectionQuery={null} submissionId={submissionId} />);

    expect(document.body).toHaveTextContent(/readme.*entries.*styles.*presets/u);
    expect(screen.queryByText('analysis panel')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Review workspace' }));
    const workspace = screen.getByRole('dialog', { name: 'Review workspace' });
    expect(within(workspace).getByRole('region', { name: 'Advisory analysis' })).toBeVisible();
  });

  it('keeps the page and decision command unchanged without an analysis slot', async () => {
    mocks.sendMutation.mockResolvedValueOnce({ schemaVersion: 2, data: {} });
    render(<SubmissionData initialSectionQuery={null} submissionId={submissionId} />);

    expect(document.body).toHaveTextContent(/readme.*entries.*styles.*presets/u);
    expect(screen.queryByText('analysis panel')).not.toBeInTheDocument();
    approveFromWorkspace();
    await waitFor(() => expect(mocks.sendMutation).toHaveBeenCalledOnce());
    expect(mocks.sendMutation.mock.calls[0]?.[0].body.data).not.toHaveProperty('analysisViewToken');
  });

  it('decides with the analysis view token and refreshes the analysis after the commit', async () => {
    mocks.sendMutation.mockResolvedValueOnce({ schemaVersion: 2, data: {} });
    const analysis = analysisSlot();
    render(<SubmissionData analysis={analysis} initialSectionQuery={null} submissionId={submissionId} />);

    approveFromWorkspace();
    await waitFor(() => expect(analysis.refresh).toHaveBeenCalledOnce());
    expect(mocks.sendMutation.mock.calls[0]?.[0].body.data).toMatchObject({
      action: 'approve',
      analysisViewToken: 'analysis_view_shown',
    });
  });

  describe('rejected feedback navigation', () => {
    beforeEach(() => {
      mocks.detailState.data = {
        ...detail(),
        decision: {
          outcome: 'rejected',
          reviewer: { role: 'moderator' },
          decidedAt: '2026-09-15T12:05:00.000Z',
          reason: 'Revise the submitted content.',
          feedbackCount: 1,
        },
      };
      mocks.sectionState.data = {
        kind: 'feedback',
        items: [{
          feedbackId: '01890d57-02d8-7cc1-98a1-123456789a11',
          code: 'REVIEW_MANUAL',
          message: 'Inspect the entry and related content.',
          locator: { area: 'entries', target: { kind: 'entry', entryId } },
          relatedLocators: [
            { area: 'assets', target: { kind: 'asset', assetId } },
            { area: 'readme', target: { kind: 'file', path: 'README.md' } },
            { area: 'styles', target: { kind: 'file', path: stylePath } },
            {
              area: 'relations',
              target: { kind: 'relation', relation: 'dependency', targetId: 'dlc:daoyuan.core' },
            },
          ],
        }],
        nextOffset: null,
        total: 1,
      };
    });

    it.each([
      { content: 'entries', focusButton: 'Inspect entry', linkName: /^Location.*Entry/u, targetId: `review-entry-${entryId}` },
      { content: 'assets', focusButton: null, linkName: /^Related.*Asset/u, targetId: `review-asset-${assetId}` },
      { content: 'readme', focusButton: null, linkName: /^Related.*README/u, targetId: 'review-file-README.md' },
      { content: 'styles', focusButton: 'Inspect style', linkName: /^Related.*Style file/u, targetId: `review-file-${stylePath}` },
    ])('closes the workspace and focuses $content from precise feedback', async ({ content, focusButton, linkName, targetId }) => {
      render(<SubmissionData initialSectionQuery={null} submissionId={submissionId} />);
      const target = screen.getByText(content);
      const focusTarget = focusButton === null
        ? target
        : screen.getByRole('button', { name: focusButton });
      fireEvent.click(screen.getByRole('button', { name: 'Review workspace' }));
      const workspace = screen.getByRole('dialog', { name: 'Review workspace' });

      fireEvent.click(within(workspace).getByRole('link', { name: linkName }));

      await waitFor(() => {
        expect(workspace).not.toBeInTheDocument();
        expect(focusTarget).toHaveFocus();
        expect(window.location.hash).toBe(`#${targetId}`);
      });
    });

    it('keeps relation feedback inside the open workspace', () => {
      render(<SubmissionData initialSectionQuery={null} submissionId={submissionId} />);
      fireEvent.click(screen.getByRole('button', { name: 'Review workspace' }));
      const workspace = screen.getByRole('dialog', { name: 'Review workspace' });
      const relation = within(workspace).getByRole('link', { name: /^Related.*dlc:daoyuan.core/u });

      expect(relation).toHaveAttribute('href', '#review-relation-dependency-dlc:daoyuan.core');
      fireEvent.click(relation);

      expect(workspace).toBeInTheDocument();
      expect(within(workspace).getByText('relations')).toBeInTheDocument();
    });
  });
});
