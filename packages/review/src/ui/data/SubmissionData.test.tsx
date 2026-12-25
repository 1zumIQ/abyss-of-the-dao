/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { ToastProvider } from '@daoyuan/ui/toast';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ReviewDecisionTransportV2,
  ReviewSubmissionDetailTransport,
  ReviewSubmissionSectionTransport,
} from '@daoyuan/review/domain';
import type { WorkshopPublicationStatusDataV1 } from '@daoyuan/publication/domain/browser-transport';

import {
  reviewClientMessages as clientMessages,
  reviewDisplayMessages as displayMessages,
} from '@daoyuan/review/testing/messages';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

import { messages } from './messages';
import { SubmissionData, type ReviewAnalysisSlot } from './SubmissionData';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const shell = (key: keyof typeof workshopShellMessages.en, parameters?: MessageParameters) => (
  translate(workshopShellMessages, 'en', key, parameters)
);
const tc = (key: keyof typeof clientMessages.en, parameters?: MessageParameters) => (
  translate(clientMessages, 'en', key, parameters)
);
const td = (key: keyof typeof displayMessages.en, parameters?: MessageParameters) => (
  translate(displayMessages, 'en', key, parameters)
);

const mocks = vi.hoisted(() => ({ notFound: vi.fn() }));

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

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const nextSubmissionId = '01890d57-02d8-7cc1-98a1-123456789a02';
const releasePublicationId = '01890d57-02d8-7cc1-98a1-123456789a03';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a09';
const presetEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a0c';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a10';
const stylePath = 'assets/theme.css';
const relationTarget = 'dlc:daoyuan.core';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const mutationToken = `review_cas_v1_${'a'.repeat(43)}`;
const entryLabel = 'Snowfield lore';
const assetLabel = 'Snow portrait';
const readme = 'Release notes for Snow.';
const decidedAt = '2026-09-15T12:05:00.000Z';
const apiRoot = (id: string) => `/workshop/api/review/submissions/${id}`;

const approvedDecision = {
  outcome: 'approved',
  reviewer: { role: 'moderator' },
  decidedAt,
  note: null,
  releasePublication: { releasePublicationId, status: 'succeeded' },
} satisfies ReviewDecisionTransportV2;
const rejectedDecision = {
  outcome: 'rejected',
  reviewer: { role: 'moderator' },
  decidedAt,
  reason: 'Revise the submitted content.',
  feedbackCount: 1,
} satisfies ReviewDecisionTransportV2;

function detail(
  id = submissionId,
  decision: ReviewDecisionTransportV2 | null = null,
): ReviewSubmissionDetailTransport {
  return {
    submission: {
      submissionId: id,
      packageId,
      displayName: 'Snow',
      version: '1.0.0',
      owner: { kind: 'community', publisherId },
      submittedAt: '2026-09-15T12:00:00.000Z',
      packageType: 'mod',
    },
    publisher: { publisherId, displayName: 'Snow Studio', username: 'snowstudio' },
    decision,
    mutationToken,
    locatorOptions: {
      entries: [{ id: entryId, label: entryLabel }],
      assets: [{ id: assetId, label: assetLabel }],
      styles: [stylePath],
      relations: { dependency: [{ id: relationTarget, label: 'Core' }], conflict: [] },
      truncated: false,
    },
    validation: {
      rulesetVersion: '2026-09-07.v1',
      summary: { gate: 'passed', errorCount: 0, warningCount: 0, infoCount: 0 },
      findingCount: 0,
      evidence: { isStale: false, staleReasons: [] },
    },
    resolution: {
      resolverVersion: 2,
      resolvable: true,
      compatibleCoreVersions: ['5.4.2'],
      attemptCount: 1,
      failedAttemptCount: 0,
      ineligibleReleases: [],
      ineligibleReleaseCount: 0,
    },
    diff: {
      isInitialRelease: true,
      baselinePackage: null,
      currentPackage: {
        type: 'mod',
        id: packageId,
        name: `${publisherId}.snow`,
        version: '1.0.0',
        displayName: 'Snow',
        publisherId,
      },
      summary: {
        packageFieldChanges: 0,
        relationChanges: 0,
        entryChanges: 0,
        assetChanges: 0,
        textFileChanges: 0,
      },
    },
    contentSummary: {
      dependencyCount: 1,
      conflictCount: 0,
      entryCount: 1,
      styleCount: 1,
      assetCount: 1,
      hasReadme: true,
      openingPresetCount: 1,
    },
    summary: 'A snowy world.',
    tags: [],
    relations: {
      dependencies: [{ relation: 'dependency', targetId: relationTarget, range: '^5.4.2' }],
      conflicts: [],
    },
  };
}

const sections = {
  entries: {
    kind: 'entries',
    contentVersion: 2,
    items: [{
      entryId, type: 'worldbook', operation: 'add', label: entryLabel, position: 0, enabled: true,
      excludeRecursion: null, preventRecursion: null, recursionWarning: false,
    }],
    total: 1,
    nextOffset: null,
  },
  assets: {
    kind: 'assets',
    items: [{
      assetId,
      asset: {
        label: assetLabel,
        path: 'assets/snow.webp',
        preview: { origin: 'draft_private', mimeType: 'image/webp', width: 480, height: 720, byteLength: 1024 },
      },
    }],
    total: 1,
    nextOffset: null,
  },
  readme: { kind: 'readme', preview: readme, sourceByteLength: readme.length, truncated: false },
  styles: { kind: 'styles', items: [{ path: stylePath, position: 0 }], total: 1, nextOffset: null },
  'opening-presets': {
    kind: 'opening-presets',
    items: [{ entryId: presetEntryId, displayName: 'Snow opening', scope: 'complete', position: 0 }],
    total: 1,
    nextOffset: null,
  },
  feedback: {
    kind: 'feedback',
    items: [{
      source: 'review',
      feedbackId: '01890d57-02d8-7cc1-98a1-123456789a11',
      code: 'content_revision',
      message: 'Inspect the entry and related content.',
      locator: { area: 'entries', target: { kind: 'entry', entryId } },
      relatedLocators: [
        { area: 'assets', target: { kind: 'asset', assetId } },
        { area: 'readme', target: { kind: 'file', path: 'README.md' } },
        { area: 'styles', target: { kind: 'file', path: stylePath } },
        { area: 'relations', target: { kind: 'relation', relation: 'dependency', targetId: relationTarget } },
      ],
    }],
    total: 1,
    nextOffset: null,
  },
} satisfies Record<string, ReviewSubmissionSectionTransport>;

function publication(version = '1.0.0'): WorkshopPublicationStatusDataV1 {
  return {
    releasePublicationId,
    packageId,
    version,
    status: 'succeeded',
    canRetry: false,
    releaseId: '01890d57-02d8-7cc1-98a1-123456789c01',
    attemptCount: 1,
    attempts: [{
      attemptId: '01890d57-02d8-7cc1-98a1-123456789b01',
      reason: 'initial',
      status: 'succeeded',
      createdAt: decidedAt,
      startedAt: '2026-09-15T12:06:00.000Z',
      finishedAt: '2026-09-15T12:07:00.000Z',
      failure: null,
    }],
    createdAt: decidedAt,
    updatedAt: '2026-09-15T12:07:00.000Z',
  };
}

type Reply = Readonly<{ status: number; body?: unknown }> | 'pending';
type RecordedRequest = Readonly<{ method: string; path: string; body: unknown }>;

/** The Workshop review API as the browser reaches it: replies by method and path, and the requests it received. */
function createReviewApi() {
  const replies = new Map<string, () => Reply>();
  const requests: RecordedRequest[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, window.location.origin);
    const method = init?.method ?? 'GET';
    const path = `${url.pathname}${url.search}`;
    requests.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    const reply = (replies.get(`${method} ${path}`) ?? replies.get(`${method} ${url.pathname}`))?.()
      ?? { status: 500, body: { schemaVersion: 1, data: { code: 'UNEXPECTED_REQUEST', message: path } } };
    if (reply === 'pending') return new Promise<Response>(() => undefined);
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  const api = {
    fetch: fetchStub,
    reply(method: string, path: string, reply: Reply | (() => Reply)) {
      replies.set(`${method} ${path}`, typeof reply === 'function' ? reply : () => reply);
      return api;
    },
    ok(method: string, path: string, schemaVersion: number, data: unknown) {
      return api.reply(method, path, { status: 200, body: { schemaVersion, data } });
    },
    fail(method: string, path: string, status: number, code: string) {
      return api.reply(method, path, { status, body: { schemaVersion: 1, data: { code, message: 'Private detail' } } });
    },
    count(method: string, pathname: string) {
      return requests.filter((request) => request.method === method && request.path.split('?')[0] === pathname).length;
    },
    requests,
  };
  return api;
}

let api: ReturnType<typeof createReviewApi>;

/** Serves a submission with every content section and presence. */
function serveSubmission(submission: ReviewSubmissionDetailTransport) {
  const root = apiRoot(submission.submission.submissionId);
  api.ok('GET', root, 4, submission)
    .reply('PUT', `${root}/presence`, { status: 200, body: { schemaVersion: 1, data: { others: [] } } })
    .reply('DELETE', `${root}/presence`, { status: 204 });
  for (const [kind, section] of Object.entries(sections)) {
    api.ok('GET', `${root}/section?section=${kind}`, 3, section);
  }
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  api = createReviewApi();
  vi.stubGlobal('fetch', api.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function Isolated({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <SWRConfig value={{
      provider: () => new Map(),
      dedupingInterval: 0,
      focusThrottleInterval: 0,
      shouldRetryOnError: false,
    }}>
      <ToastProvider>{children}</ToastProvider>
    </SWRConfig>
  );
}

function renderSubmission(props: Partial<ComponentProps<typeof SubmissionData>> = {}) {
  const element = (next: Partial<ComponentProps<typeof SubmissionData>>) => (
    <Isolated>
      <SubmissionData initialSectionQuery={null} submissionId={submissionId} {...props} {...next} />
    </Isolated>
  );
  const view = render(element({}));
  return { ...view, rerenderWith: (next: Partial<ComponentProps<typeof SubmissionData>>) => view.rerender(element(next)) };
}

/** Waits until the submission and its content sections are on the page. */
async function contentLoaded() {
  // An entry row's button reads its label, then its badges and ID.
  await screen.findByRole('button', { name: (name) => name.startsWith(entryLabel) });
  await screen.findByRole('button', { name: stylePath });
}

const workspaceName = tc('reviewworkspace.reviewWorkspace');
const rejectionReason = tc('reviewdecisionform.overallRejectionReason');
const issueDescription = tc('feedbacklocatoreditor.issueDescription');

function openWorkspace(): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: workspaceName }));
  return screen.getByRole('dialog', { name: workspaceName });
}

function closeWorkspace(): void {
  fireEvent.click(screen.getByRole('button', { name: tc('reviewworkspace.closeReviewWorkspace') }));
}

function chooseReject(): void {
  fireEvent.click(screen.getByRole('tab', { name: tc('reviewdecisionform.rejectAndRequestRevisions') }));
}

function approveFromWorkspace(): void {
  openWorkspace();
  fireEvent.click(screen.getByRole('button', { name: tc('reviewdecisionform.approveAndPublish') }));
  fireEvent.click(screen.getByRole('button', {
    name: tc('reviewdecisionconfirmationpolicy.confirmApprovalAndPublication'),
  }));
}

/** Serves the submission and opens the workspace on a rejection draft. */
async function startRejection() {
  serveSubmission(detail());
  const view = renderSubmission();
  await contentLoaded();
  openWorkspace();
  chooseReject();
  return view;
}

function analysisSlot(): ReviewAnalysisSlot & { refresh: ReturnType<typeof vi.fn> } {
  return {
    section: <section aria-label="Advisory analysis">analysis panel</section>,
    viewToken: 'analysis_view_shown',
    refresh: vi.fn(async () => undefined),
  };
}

/** Serves the approved submission and its publication, recorded for the given version. */
function serveApprovedSubmission(version?: string): void {
  serveSubmission(detail(submissionId, approvedDecision));
  api.ok('GET', `/workshop/api/review/publications/${releasePublicationId}`, 1, publication(version));
}

/** Serves the submission and an approval that commits with a pending publication. */
function serveApprovalCommit(): void {
  serveSubmission(detail());
  api.ok('POST', `${apiRoot(submissionId)}/decisions`, 2, {
    ...approvedDecision, releasePublication: { releasePublicationId, status: 'pending' },
  });
}

function decisionPosts() {
  return api.requests.filter(({ method, path }) => (
    method === 'POST' && path === `${apiRoot(submissionId)}/decisions`
  ));
}

function level2Headings(container: HTMLElement): string[] {
  return within(container).getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent ?? '');
}

const modalPath = '@daoyuan/review/ui/client/ReviewSubmissionModal';

/** Holds the entry modal's code; the returned function lets it arrive, or fail with an error. */
function holdModalCode(): (error?: Error) => void {
  let settle!: (error?: Error) => void;
  const arrived = new Promise<void>((resolve, reject) => {
    settle = (error) => { if (error) reject(error); else resolve(); };
  });
  vi.doMock(modalPath, async (importOriginal) => {
    await arrived;
    return importOriginal();
  });
  return settle;
}

/** Types a rejection reason, closes the workspace, then opens the entry while the modal's code is held. */
async function openEntryFromDraft() {
  await startRejection();
  api.reply('GET', `${apiRoot(submissionId)}/entries/${entryId}`, 'pending');
  fireEvent.change(screen.getByLabelText(rejectionReason), { target: { value: 'Describe the climate.' } });
  closeWorkspace();
  openEntry();
}

function openEntry(): void {
  fireEvent.click(screen.getByRole('button', { name: (name) => name.startsWith(entryLabel) }));
}

describe('entry details whose code has not arrived', () => {
  afterEach(() => {
    vi.doUnmock(modalPath);
    vi.restoreAllMocks();
  });

  it('leaves the decision usable until the details open', async () => {
    const deliver = holdModalCode();
    await openEntryFromDraft();

    openWorkspace();
    fireEvent.change(screen.getByLabelText(rejectionReason), { target: { value: 'Describe the winter.' } });
    expect(screen.getByLabelText(rejectionReason)).toHaveValue('Describe the winter.');
    closeWorkspace();

    await act(async () => { deliver(); });
    expect(await screen.findByRole('dialog', { name: tc('reviewsubmissionmodal.loadingDetails') })).toBeInTheDocument();
  });

  it('keeps the decision draft and opens the entry on the next click when the code fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fail = holdModalCode();
    await openEntryFromDraft();
    await act(async () => { fail(new TypeError('Failed to fetch dynamically imported module')); });

    expect((await screen.findAllByText(t('reviewsubmissionmodaldata.detailsCouldNotOpen'))).length).toBeGreaterThan(0);
    openWorkspace();
    expect(screen.getByLabelText(rejectionReason)).toHaveValue('Describe the climate.');
    closeWorkspace();

    holdModalCode()();
    openEntry();
    expect(await screen.findByRole('dialog', { name: tc('reviewsubmissionmodal.loadingDetails') })).toBeInTheDocument();
  });
});

describe('SubmissionData frame', () => {
  it('leads back to the review desk from the submission page', async () => {
    serveSubmission(detail());
    renderSubmission();

    // The breadcrumb landmark is named by the administration frame's catalog, which its package keeps private.
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByRole('link', { name: t('reviewframe.reviewDesk') }))
      .toHaveAttribute('href', '/workshop/review');
    expect(await within(crumbs).findByText('Snow v1.0.0')).toBeVisible();
  });

  it('keeps a missing submission inside the review frame with a way back to the desk', async () => {
    api.fail('GET', apiRoot(submissionId), 404, 'SUBMISSION_NOT_FOUND');
    renderSubmission();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('heading', { name: t('reviewsubmissiondata.thisSubmissionCouldNotBeFound') }))
      .toBeVisible();
    expect(within(alert).getByRole('link', { name: t('reviewframe.backToTheReviewDesk') }))
      .toHaveAttribute('href', '/workshop/review');
    expect(screen.getByRole('navigation', { name: 'Administration navigation' })).toBeVisible();
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
      .getByRole('link', { name: t('reviewframe.reviewDesk') })).toHaveAttribute('href', '/workshop/review');
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it('loads the submission in one status inside the review frame', () => {
    api.reply('GET', apiRoot(submissionId), 'pending');
    renderSubmission();

    expect(screen.getByRole('navigation', { name: 'Administration navigation' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: t('reviewsubmissiondata.reviewSubmission') }))
      .toBeInTheDocument();
    expect(screen.getByRole('status', { name: t('reviewsubmissiondata.loadingSubmittedContent') }))
      .toBeInTheDocument();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('reads the submission again from a failure inside the review frame', async () => {
    api.fail('GET', apiRoot(submissionId), 503, 'SERVICE_UNAVAILABLE');
    renderSubmission();

    const alert = await screen.findByRole('alert');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeVisible();
    serveSubmission(detail());
    fireEvent.click(within(alert).getByRole('button', { name: shell('failurestate.tryAgain') }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Snow v1.0.0' })).toBeInTheDocument();
    expect(api.count('GET', apiRoot(submissionId))).toBe(2);
  });

  it('withdraws publication data for another version and retries only the publication read', async () => {
    serveApprovedSubmission('2.0.0');
    renderSubmission({ initialSectionQuery: { kind: 'readme' } });

    const alert = await screen.findByRole('alert');
    expect(screen.queryByRole('region', { name: td('reviewdecision.reviewDecision') })).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByText(shell('failuredetails.line')));
    expect(within(alert).getByText(/REVIEW_DATA_INTEGRITY_FAILED/u)).toBeVisible();

    const before = api.requests.length;
    fireEvent.click(within(alert).getByRole('button', { name: shell('failurestate.tryAgain') }));

    await waitFor(() => expect(api.requests.length).toBe(before + 1));
    expect(api.requests.at(-1)).toMatchObject({
      method: 'GET',
      path: `/workshop/api/review/publications/${releasePublicationId}`,
    });
  });
});

describe('SubmissionData layout', () => {
  it('places submitted content in the main column and checks, changes and publication in the aside', async () => {
    serveApprovedSubmission();
    renderSubmission();
    await contentLoaded();

    const aside = await screen.findByRole('complementary');
    await within(aside).findByRole('region', { name: td('publicationstatus.publicationStatus') });
    expect(level2Headings(aside)).toEqual([
      t('reviewvalidationdata.validationReport'),
      td('reviewdiffsummary.changeSummary'),
      td('publicationstatus.publicationStatus'),
    ]);
    expect(within(aside).getByRole('link', { name: t('reviewsubmissiondata.openSeparatePublicationRecord') }))
      .toHaveAttribute('href', `/workshop/review/publications/${releasePublicationId}`);
    const mainColumn = screen.getAllByRole('heading', { level: 2 })
      .filter((heading) => !aside.contains(heading))
      .map(({ textContent }) => textContent);
    expect(mainColumn).toEqual([
      t('reviewassetssectiondata.imageAsset'),
      t('reviewreadmesectiondata.releaseDescriptionReadme'),
      t('reviewentriessectiondata.entry'),
      t('reviewstylessectiondata.style'),
      t('reviewopeningpresetssectiondata.openingPresets'),
    ]);
  });

  it('keeps dependency checks in the workspace and publication out of it', async () => {
    serveApprovedSubmission();
    renderSubmission();
    await screen.findByRole('region', { name: td('publicationstatus.publicationStatus') });

    const workspace = openWorkspace();

    expect(within(workspace).getByRole('region', { name: td('relationspanel.dependenciesAndConflicts') }))
      .toBeInTheDocument();
    expect(within(workspace).getByRole('region', { name: td('resolutionevidence.resolutionEvidence') }))
      .toBeInTheDocument();
    expect(within(workspace).getByRole('region', { name: td('reviewdecision.reviewDecision') }))
      .toBeInTheDocument();
    expect(within(workspace).queryByRole('region', { name: td('publicationstatus.publicationStatus') }))
      .not.toBeInTheDocument();
  });

  it('opens the entry modal from a deep-linked entry query', async () => {
    serveSubmission(detail());
    api.ok('GET', `${apiRoot(submissionId)}/entries/${entryId}`, 3, {
      entryId, contentVersion: 2, type: 'worldbook', operation: 'add', content: { unexpected: 'shape' },
    });
    renderSubmission({ initialSectionQuery: { kind: 'entry', entryId } });

    expect(await screen.findByRole('dialog', { name: entryLabel })).toBeInTheDocument();
  });

  it('opens an entry of a submission without assets without asking for its images', async () => {
    const submission = detail();
    serveSubmission({ ...submission, contentSummary: { ...submission.contentSummary, assetCount: 0 } });
    api.ok('GET', `${apiRoot(submissionId)}/entries/${entryId}`, 3, {
      entryId, contentVersion: 2, type: 'worldbook', operation: 'add', content: { unexpected: 'shape' },
    });
    renderSubmission({ initialSectionQuery: { kind: 'entry', entryId } });
    await screen.findByRole('dialog', { name: entryLabel });
    await waitFor(() => expect(api.count('GET', `${apiRoot(submissionId)}/entries/${entryId}`)).toBe(1));

    expect(api.requests.filter(({ path }) => path.includes('section=assets'))).toEqual([]);
  });

  it('closes the modal when the page moves to a list query', async () => {
    serveSubmission(detail());
    api.reply('GET', `${apiRoot(submissionId)}/entries/${entryId}`, 'pending');
    const view = renderSubmission({ initialSectionQuery: { kind: 'entry', entryId } });
    await screen.findByRole('dialog');

    view.rerenderWith({ initialSectionQuery: { kind: 'readme' } });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('region', { name: t('reviewreadmesectiondata.releaseDescriptionReadme') }))
      .toBeInTheDocument();
  });

  it.each([
    ['relations', { kind: 'relations', offset: 0 }, td('relationspanel.dependenciesAndConflicts')],
    ['feedback', { kind: 'feedback', offset: 0 }, td('reviewdecision.reviewDecision')],
  ] as const)('opens the workspace for a %s deep link', async (_kind, initialSectionQuery, regionName) => {
    serveSubmission(detail());
    renderSubmission({ initialSectionQuery });

    const workspace = await screen.findByRole('dialog', { name: workspaceName });

    expect(within(workspace).getByRole('region', { name: regionName })).toBeInTheDocument();
  });

  it('chooses rejection for a feedback deep link', async () => {
    serveSubmission(detail());
    renderSubmission({ initialSectionQuery: { kind: 'feedback', offset: 0 } });

    await screen.findByRole('dialog', { name: workspaceName });

    expect(screen.getByRole('tab', { name: tc('reviewdecisionform.rejectAndRequestRevisions') }))
      .toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: rejectionReason })).toBeInTheDocument();
  });
});

describe('SubmissionData decision draft', () => {
  it('keeps the rejection reason across closing and reopening the workspace', async () => {
    await startRejection();
    fireEvent.change(screen.getByRole('textbox', { name: rejectionReason }), { target: { value: '保留这份未提交原因' } });

    closeWorkspace();
    expect(screen.queryByRole('textbox', { name: rejectionReason })).not.toBeInTheDocument();
    openWorkspace();

    expect(screen.getByRole('textbox', { name: rejectionReason })).toHaveValue('保留这份未提交原因');
  });

  it('keeps the rejection reason while the submission refreshes in the background', async () => {
    await startRejection();
    fireEvent.change(screen.getByRole('textbox', { name: rejectionReason }), { target: { value: '保留这份未提交原因' } });

    act(() => { window.dispatchEvent(new Event('focus')); });

    await waitFor(() => expect(api.count('GET', apiRoot(submissionId))).toBe(2));
    expect(screen.getByRole('textbox', { name: rejectionReason })).toHaveValue('保留这份未提交原因');
  });

  it('starts the next submission with an empty draft and a closed workspace', async () => {
    serveSubmission(detail(nextSubmissionId));
    const view = await startRejection();
    fireEvent.change(screen.getByRole('textbox', { name: rejectionReason }), { target: { value: '下一份提交不应保留' } });

    view.rerenderWith({ submissionId: nextSubmissionId });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: workspaceName })).not.toBeInTheDocument());
    await screen.findByRole('button', { name: workspaceName });
    openWorkspace();
    chooseReject();

    expect(screen.getByRole('textbox', { name: rejectionReason })).toHaveValue('');
  });

  it('keeps precise feedback across closing and reopening the workspace', async () => {
    await startRejection();
    fireEvent.click(screen.getByRole('button', { name: tc('reviewdecisionform.addLocationIssue') }));
    fireEvent.change(screen.getByRole('textbox', { name: issueDescription }), { target: { value: 'First issue' } });

    closeWorkspace();
    expect(screen.queryByRole('textbox', { name: issueDescription })).not.toBeInTheDocument();
    openWorkspace();

    expect(screen.getByRole('textbox', { name: issueDescription })).toHaveValue('First issue');
  });

  it('edits and removes precise feedback items independently', async () => {
    await startRejection();
    const addIssue = screen.getByRole('button', { name: tc('reviewdecisionform.addLocationIssue') });
    fireEvent.click(addIssue);
    fireEvent.click(addIssue);
    const [first, second] = screen.getAllByRole('textbox', { name: issueDescription });
    fireEvent.change(first!, { target: { value: 'First issue' } });
    fireEvent.change(second!, { target: { value: 'Second issue' } });
    fireEvent.change(first!, { target: { value: 'Updated first issue' } });
    expect(second).toHaveValue('Second issue');

    fireEvent.click(screen.getByRole('button', { name: tc('reviewdecisionform.removeLocationIssue', { value1: '1' }) }));

    expect(screen.getByRole('textbox', { name: issueDescription })).toHaveValue('Second issue');
  });
});

describe('SubmissionData analysis slot', () => {
  it.each([
    ['before a decision', null],
    ['after a decision', { ...rejectedDecision, feedbackCount: 0 }],
  ] as const)('renders the analysis section in the review workspace %s', async (_name, decision) => {
    serveSubmission(detail(submissionId, decision));
    renderSubmission({ analysis: analysisSlot() });
    await contentLoaded();

    expect(screen.queryByRole('region', { name: 'Advisory analysis' })).not.toBeInTheDocument();
    const workspace = openWorkspace();

    expect(within(workspace).getByRole('region', { name: 'Advisory analysis' })).toBeVisible();
  });

  it('decides without an analysis view token when no analysis is shown', async () => {
    serveApprovalCommit();
    renderSubmission();
    await contentLoaded();

    approveFromWorkspace();

    await waitFor(() => expect(decisionPosts()).toHaveLength(1));
    expect(decisionPosts()[0]!.body).toMatchObject({ data: { action: 'approve', mutationToken } });
    expect(decisionPosts()[0]!.body).not.toHaveProperty('data.analysisViewToken');
  });

  it('decides with the analysis view token and refreshes the analysis after the commit', async () => {
    serveApprovalCommit();
    const analysis = analysisSlot();
    renderSubmission({ analysis });
    await contentLoaded();

    approveFromWorkspace();

    await waitFor(() => expect(analysis.refresh).toHaveBeenCalledOnce());
    expect(decisionPosts()[0]!.body).toMatchObject({
      data: { action: 'approve', analysisViewToken: 'analysis_view_shown' },
    });
  });
});

describe('SubmissionData rejected feedback navigation', () => {
  /** A locator link: the area prefix, then the locator's label. */
  const locatorLink = (prefix: string, label: string) => (name: string) => (
    name.startsWith(prefix) && name.endsWith(label)
  );
  const location = td('reviewdecision.location');
  const related = td('reviewdecision.related');

  beforeEach(() => {
    serveSubmission(detail(submissionId, rejectedDecision));
  });

  it.each([
    {
      content: 'entries',
      region: t('reviewentriessectiondata.entry'),
      link: locatorLink(location, td('reviewlocatorlabel.entry', { value1: entryId, value2: '' })),
      targetId: `review-entry-${entryId}`,
    },
    {
      content: 'assets',
      region: t('reviewassetssectiondata.imageAsset'),
      link: locatorLink(related, td('reviewlocatorlabel.asset', { value1: assetId, value2: '' })),
      targetId: `review-asset-${assetId}`,
    },
    {
      content: 'readme',
      region: t('reviewreadmesectiondata.releaseDescriptionReadme'),
      // The README locator label is the file name, not catalog copy.
      link: locatorLink(related, 'README'),
      targetId: 'review-file-README.md',
    },
    {
      content: 'styles',
      region: t('reviewstylessectiondata.style'),
      link: locatorLink(related, td('reviewlocatorlabel.styleFile', { value1: stylePath, value2: '' })),
      targetId: `review-file-${stylePath}`,
    },
  ])('closes the workspace and focuses $content from precise feedback', async ({ region, link, targetId }) => {
    renderSubmission();
    await contentLoaded();
    const content = screen.getByRole('region', { name: region });
    const workspace = openWorkspace();

    fireEvent.click(await within(workspace).findByRole('link', { name: link }));

    await waitFor(() => {
      expect(workspace).not.toBeInTheDocument();
      expect(window.location.hash).toBe(`#${targetId}`);
    });
    expect(content).toContainElement(document.activeElement as HTMLElement);
  });

  describe('with more than one page', () => {
    const [firstItem] = sections.feedback.items;
    const secondPageMessage = 'Revise the hundred and first location.';
    const previousPage = shell('pagerlabels.previousPage');
    const nextPage = shell('pagerlabels.nextPage');

    beforeEach(() => {
      const path = `${apiRoot(submissionId)}/section?section=feedback`;
      api.ok('GET', path, 3, { ...sections.feedback, total: 101, nextOffset: 100 })
        .ok('GET', `${path}&offset=100`, 3, {
          kind: 'feedback',
          items: [{ ...firstItem, feedbackId: '01890d57-02d8-7cc1-98a1-123456789a12', message: secondPageMessage }],
          total: 101,
          nextOffset: null,
        });
    });

    it('reads the next page of feedback and returns to the first', async () => {
      renderSubmission();
      await contentLoaded();
      const workspace = openWorkspace();
      expect(await within(workspace).findByText(firstItem.message)).toBeVisible();

      fireEvent.click(within(workspace).getByRole('button', { name: nextPage }));
      expect(await within(workspace).findByText(secondPageMessage)).toBeVisible();
      expect(within(workspace).queryByText(firstItem.message)).not.toBeInTheDocument();

      fireEvent.click(within(workspace).getByRole('button', { name: previousPage }));
      expect(await within(workspace).findByText(firstItem.message)).toBeVisible();
    });

    it('opens the page a feedback deep link names', async () => {
      renderSubmission({ initialSectionQuery: { kind: 'feedback', offset: 100 } });

      const workspace = await screen.findByRole('dialog', { name: workspaceName });

      expect(await within(workspace).findByText(secondPageMessage)).toBeVisible();
      expect(within(workspace).getByRole('button', { name: previousPage })).toBeEnabled();
    });
  });

  it('keeps relation feedback inside the open workspace', async () => {
    renderSubmission();
    await contentLoaded();
    const workspace = openWorkspace();
    const relation = await within(workspace).findByRole('link', {
      name: locatorLink(related, `${td('relationspanel.dependency')} · ${relationTarget}`),
    });

    expect(relation).toHaveAttribute('href', `#review-relation-dependency-${relationTarget}`);
    fireEvent.click(relation);

    expect(workspace).toBeInTheDocument();
    expect(within(workspace).getByRole('region', { name: td('relationspanel.dependenciesAndConflicts') }))
      .toBeInTheDocument();
  });
});
