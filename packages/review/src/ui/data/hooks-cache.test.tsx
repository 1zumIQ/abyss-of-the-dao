/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  SWRConfig,
  type Cache,
} from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ReviewSubmissionDetailTransport,
  ReviewSubmissionSectionTransport,
} from '@daoyuan/review/domain';
import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';

import { useReviewSubmission, useReviewSubmissionSection } from './hooks';
import { useReviewSectionPage } from './use-review-section-page';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const detailPath = `/workshop/api/review/submissions/${submissionId}`;
const sectionPath = `${detailPath}/section`;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const currentPackage = {
  type: 'mod' as const,
  id: packageId,
  name: `${publisherId}.snow`,
  version: '1.0.0',
  displayName: 'Snow',
  publisherId,
};

function detail(
  initialSections?: ReviewSubmissionDetailTransport['initialSections'],
): ReviewSubmissionDetailTransport {
  return {
    submission: {
      submissionId,
      packageId,
      displayName: 'Snow',
      version: '1.0.0',
      owner: { kind: 'community', publisherId },
      submittedAt: '2026-09-15T12:00:00.000Z',
      packageType: 'mod',
    },
    publisher: { publisherId, displayName: 'Snow Studio', username: 'snowstudio' },
    decision: null,
    mutationToken: `review_cas_v1_${'a'.repeat(43)}`,
    locatorOptions: {
      entries: [], assets: [], styles: [], relations: { dependency: [], conflict: [] }, truncated: false,
    },
    validation: {
      rulesetVersion: '2026-09-07.v1',
      summary: { gate: 'passed', errorCount: 0, warningCount: 0, infoCount: 0 },
      findingCount: 0,
      evidence: { isStale: false, staleReasons: [] },
    },
    resolution: {
      resolverVersion: 1, resolvable: true, compatibleCoreVersions: [], attemptCount: 1, failedAttemptCount: 0,
    },
    diff: {
      isInitialRelease: true,
      baselinePackage: null,
      currentPackage,
      summary: { packageFieldChanges: 0, relationChanges: 0, entryChanges: 0, assetChanges: 0, textFileChanges: 0 },
    },
    contentSummary: {
      dependencyCount: 0, conflictCount: 0, entryCount: 0, styleCount: 0, assetCount: 0,
      hasReadme: true, openingPresetCount: 0,
    },
    ...(initialSections === undefined ? {} : { initialSections }),
    summary: 'A snowy world.',
    tags: [],
    relations: { dependencies: [], conflicts: [] },
  };
}

const entriesPage = (total: number, nextOffset: number | null) => ({
  kind: 'entries', contentVersion: 2, items: [], total, nextOffset,
}) satisfies ReviewSubmissionSectionTransport;

const sections: Readonly<Record<string, ReviewSubmissionSectionTransport>> = {
  'section=package': { kind: 'package', package: currentPackage, summary: 'A snowy world.', tags: [] },
  'section=relations': { kind: 'relations', items: [], total: 0, nextOffset: null },
  'section=readme': { kind: 'readme', preview: null, sourceByteLength: 0, truncated: false },
  'section=entries&offset=40': entriesPage(41, null),
};

/**
 * The review read API as the browser reaches it. Each detail read takes the
 * next queued detail; the last one repeats.
 */
function createReviewApi(...details: ReviewSubmissionDetailTransport[]) {
  const requests: string[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, window.location.origin);
    requests.push(`${url.pathname}${url.search}`);
    const body = url.pathname === detailPath
      ? { schemaVersion: 4, data: details.length > 1 ? details.shift() : details[0] }
      : { schemaVersion: 3, data: sections[url.search.slice(1)] };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchStub);
  return {
    detailReads: () => requests.filter((path) => path.split('?')[0] === detailPath),
    sectionReads: () => requests.filter((path) => path.startsWith(sectionPath)),
  };
}

function createWrapper(cache: Cache) {
  return function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return (
      <SWRConfig value={{ dedupingInterval: 1, provider: () => cache }}>
        {children}
      </SWRConfig>
    );
  };
}

const settle = () => new Promise((resolve) => { setTimeout(resolve, 5); });

beforeEach(() => {
  // Section pages are recorded per history entry; every test starts on a fresh one.
  window.history.replaceState(null, '', window.location.href);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useReviewSubmissionSection', () => {
  it('reuses frozen section snapshots when returning to an earlier section', async () => {
    const api = createReviewApi(detail());
    const wrapper = createWrapper(new Map());
    const packageView = renderHook(
      () => useReviewSubmissionSection(submissionId, { kind: 'package' }),
      { wrapper },
    );
    await waitFor(() => expect(packageView.result.current.data?.kind).toBe('package'));
    packageView.unmount();
    await settle();
    const relationsView = renderHook(
      () => useReviewSubmissionSection(submissionId, { kind: 'relations', offset: 0 }),
      { wrapper },
    );
    await waitFor(() => expect(relationsView.result.current.data?.kind).toBe('relations'));
    relationsView.unmount();
    await settle();

    const revisit = renderHook(
      () => useReviewSubmissionSection(submissionId, { kind: 'package' }),
      { wrapper },
    );
    await waitFor(() => expect(revisit.result.current.data?.kind).toBe('package'));
    act(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    await settle();

    expect(api.sectionReads()).toEqual([`${sectionPath}?section=package`, `${sectionPath}?section=relations`]);
  });

  it('reads a frozen section again only on an explicit reload', async () => {
    const api = createReviewApi(detail());
    const view = renderHook(
      () => useReviewSubmissionSection(submissionId, { kind: 'package' }),
      { wrapper: createWrapper(new Map()) },
    );
    await waitFor(() => expect(view.result.current.data?.kind).toBe('package'));

    await act(async () => { await view.result.current.mutate(); });

    expect(api.sectionReads()).toEqual([`${sectionPath}?section=package`, `${sectionPath}?section=package`]);
  });
});

describe('review initial section loading', () => {
  it('asks for bundled first pages on the first read and reuses them without a section read', async () => {
    const section = entriesPage(41, 40);
    const api = createReviewApi(detail([section]), detail());
    const wrapper = createWrapper(new Map());
    const submission = renderHook(() => useReviewSubmission(submissionId), { wrapper });
    await waitFor(() => expect(submission.result.current.data).toBeDefined());

    const entries = renderHook(() => useReviewSectionPage(submissionId, 'entries'), { wrapper });

    await waitFor(() => expect(entries.result.current.page).toEqual(section));
    expect(api.detailReads()).toEqual([`${detailPath}?include=initial-sections`]);
    expect(api.sectionReads()).toEqual([]);
  });

  it('refreshes only metadata afterwards and pages on from the bundled page', async () => {
    const section = entriesPage(41, 40);
    const api = createReviewApi(detail([section]), detail());
    const wrapper = createWrapper(new Map());
    const submission = renderHook(() => useReviewSubmission(submissionId), { wrapper });
    await waitFor(() => expect(submission.result.current.data).toBeDefined());
    const entries = renderHook(() => useReviewSectionPage(submissionId, 'entries'), { wrapper });
    await waitFor(() => expect(entries.result.current.page).toEqual(section));

    await act(async () => { await submission.result.current.mutate(); });
    expect(api.detailReads().at(-1)).toBe(detailPath);
    expect(entries.result.current.page).toEqual(section);
    act(() => entries.result.current.onNext());

    await waitFor(() => expect(api.sectionReads()).toEqual([`${sectionPath}?section=entries&offset=40`]));
  });

  it('seeds pages in the current actor scope and bootstraps again after an actor change', async () => {
    let scopeKey = 'actor-a';
    const wrapper = ({ children }: Readonly<{ children: ReactNode }>) => (
      <WorkshopDataProvider scopeKey={scopeKey}>{children}</WorkshopDataProvider>
    );
    const api = createReviewApi(detail([entriesPage(1, null)]), detail([entriesPage(2, null)]));
    const view = renderHook(() => {
      const submission = useReviewSubmission(submissionId);
      const entries = useReviewSectionPage(submissionId, 'entries', Boolean(submission.data));
      return { submission, entries };
    }, { wrapper });
    await waitFor(() => expect(view.result.current.entries.page?.total).toBe(1));

    scopeKey = 'actor-b';
    view.rerender();

    await waitFor(() => expect(view.result.current.entries.page?.total).toBe(2));
    expect(api.sectionReads()).toEqual([]);
    expect(api.detailReads()).toEqual([
      `${detailPath}?include=initial-sections`,
      `${detailPath}?include=initial-sections`,
    ]);
  });

  it('reads sections when the detail has no initial bundle', async () => {
    const api = createReviewApi(detail());
    const wrapper = createWrapper(new Map());
    const submission = renderHook(() => useReviewSubmission(submissionId), { wrapper });
    await waitFor(() => expect(submission.result.current.data).toBeDefined());

    const readme = renderHook(() => useReviewSubmissionSection(submissionId, { kind: 'readme' }), { wrapper });

    await waitFor(() => expect(readme.result.current.data?.kind).toBe('readme'));
    expect(api.sectionReads()).toEqual([`${sectionPath}?section=readme`]);
  });
});
