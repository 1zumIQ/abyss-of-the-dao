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
  ReviewSubmissionDiffTransport,
  ReviewSubmissionEntryRawTransport,
  ReviewSubmissionSectionTransport,
} from '@daoyuan/review/domain';
import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';

import {
  useReviewSubmission,
  useReviewSubmissionDiff,
  useReviewSubmissionEntry,
  useReviewSubmissionSection,
} from './hooks';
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
      resolverVersion: 2, resolvable: true, compatibleCoreVersions: [], attemptCount: 1, failedAttemptCount: 0,
      ineligibleReleases: [], ineligibleReleaseCount: 0,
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

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a09';
const entryPath = `${detailPath}/entries/${entryId}`;
const diffPath = `${detailPath}/diff`;
const addedEntry = {
  entryId, contentVersion: 2, type: 'worldbook', operation: 'add', content: { content: 'Snow.' },
} satisfies ReviewSubmissionEntryRawTransport;
const replacementWithoutOriginal = {
  entryId,
  contentVersion: 4,
  type: 'worldbook',
  operation: 'replace',
  target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow_field' },
  patch: [{ op: 'replace', path: '/worldbook/content', value: 'Snow.' }],
  effect: { status: 'original-unavailable' },
} satisfies ReviewSubmissionEntryRawTransport;
const nothingCut = { totalCount: 0, visibleCount: 0, truncated: false } as const;
const emptyDiff = {
  ...detail().diff,
  contentVersion: 2,
  packageChanges: [],
  relationChanges: [],
  entryChanges: [],
  assetChanges: [],
  readmeChange: null,
  styleChanges: [],
  replacements: [],
  entryLabels: {},
  conversions: [],
  sections: {
    packageChanges: nothingCut,
    relationChanges: nothingCut,
    entryChanges: nothingCut,
    entryFieldChanges: nothingCut,
    valueChanges: nothingCut,
    assetChanges: nothingCut,
    styleChanges: nothingCut,
  },
} satisfies ReviewSubmissionDiffTransport;

/**
 * The review read API as the browser reaches it. Each detail read takes the
 * next queued detail; the last one repeats.
 */
function createReviewApi(...details: ReviewSubmissionDetailTransport[]) {
  const requests: string[] = [];
  let entry: ReviewSubmissionEntryRawTransport = addedEntry;
  let unavailable = false;
  const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, window.location.origin);
    requests.push(`${url.pathname}${url.search}`);
    if (unavailable) {
      unavailable = false;
      return new Response(null, { status: 503 });
    }
    const body = url.pathname === detailPath
      ? { schemaVersion: 4, data: details.length > 1 ? details.shift() : details[0] }
      : url.pathname === entryPath ? { schemaVersion: 3, data: entry }
      : url.pathname === diffPath ? { schemaVersion: 2, data: emptyDiff }
      : { schemaVersion: 3, data: sections[url.search.slice(1)] };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchStub);
  return {
    failNextRead() { unavailable = true; },
    detailReads: () => requests.filter((path) => path.split('?')[0] === detailPath),
    sectionReads: () => requests.filter((path) => path.startsWith(sectionPath)),
    readsOf: (path: string) => requests.filter((request) => request === path).length,
    serveEntry(next: ReviewSubmissionEntryRawTransport) { entry = next; },
  };
}

function createWrapper(cache: Cache, errorRetryInterval?: number) {
  return function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return (
      <SWRConfig value={{ dedupingInterval: 1, provider: () => cache, ...(errorRetryInterval === undefined ? {} : { errorRetryInterval }) }}>
        {children}
      </SWRConfig>
    );
  };
}

type Wrapper = ReturnType<typeof createWrapper>;

/** Mounts a section read and waits until it shows that section. */
async function showSection(
  wrapper: Wrapper,
  query: NonNullable<Parameters<typeof useReviewSubmissionSection>[1]>,
) {
  const view = renderHook(() => useReviewSubmissionSection(submissionId, query), { wrapper });
  await waitFor(() => expect(view.result.current.data?.kind).toBe(query.kind));
  return view;
}

async function showSubmission(wrapper: Wrapper) {
  const view = renderHook(() => useReviewSubmission(submissionId), { wrapper });
  await waitFor(() => expect(view.result.current.data).toBeDefined());
  return view;
}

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
    (await showSection(wrapper, { kind: 'package' })).unmount();
    (await showSection(wrapper, { kind: 'relations', offset: 0 })).unmount();

    await showSection(wrapper, { kind: 'package' });
    act(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    // A later read shows that the return and the events have been answered: a section that
    // revalidated would be read again before it.
    await showSection(wrapper, { kind: 'readme' });

    expect(api.sectionReads()).toEqual([
      `${sectionPath}?section=package`,
      `${sectionPath}?section=relations`,
      `${sectionPath}?section=readme`,
    ]);
  });

  it('reads a frozen section again only on an explicit reload', async () => {
    const api = createReviewApi(detail());
    const view = await showSection(createWrapper(new Map()), { kind: 'package' });

    await act(async () => { await view.result.current.mutate(); });

    expect(api.sectionReads()).toEqual([`${sectionPath}?section=package`, `${sectionPath}?section=package`]);
  });
});

describe('frozen submission entries and diffs', () => {
  /** Opens the entry as the modal does: a mounted hook that then gets a target. */
  function entryModal(wrapper: Wrapper) {
    const view = renderHook(
      ({ target }: Readonly<{ target: string | null }>) => useReviewSubmissionEntry(submissionId, target),
      { wrapper, initialProps: { target: null as string | null } },
    );
    return {
      async open() {
        view.rerender({ target: entryId });
        await waitFor(() => expect(view.result.current.data?.entryId).toBe(entryId));
        await waitFor(() => expect(view.result.current.isValidating).toBe(false));
      },
      close() { view.rerender({ target: null }); },
    };
  }

  /** The page regains focus and its connection, then answers one later read. */
  async function returnToPage(wrapper: Wrapper) {
    act(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    (await showSection(wrapper, { kind: 'readme' })).unmount();
  }

  it('reads an entry once across focus and reopening', async () => {
    const api = createReviewApi(detail());
    const wrapper = createWrapper(new Map());
    const modal = entryModal(wrapper);
    await modal.open();

    await returnToPage(wrapper);
    modal.close();
    await modal.open();
    await returnToPage(wrapper);

    expect(api.readsOf(entryPath)).toBe(1);
  });

  it('reads a diff once across focus and reopening', async () => {
    const api = createReviewApi(detail());
    const wrapper = createWrapper(new Map());
    const view = renderHook(
      ({ enabled }: Readonly<{ enabled: boolean }>) => useReviewSubmissionDiff(submissionId, enabled),
      { wrapper, initialProps: { enabled: true } },
    );
    await waitFor(() => expect(view.result.current.data).toBeDefined());

    await returnToPage(wrapper);
    view.rerender({ enabled: false });
    view.rerender({ enabled: true });
    await returnToPage(wrapper);

    expect(api.readsOf(diffPath)).toBe(1);
  });

  it('asks again once per opening for an original that was unavailable', async () => {
    const api = createReviewApi(detail());
    api.serveEntry(replacementWithoutOriginal);
    const wrapper = createWrapper(new Map());
    const modal = entryModal(wrapper);
    await modal.open();
    expect(api.readsOf(entryPath)).toBe(1);

    modal.close();
    await modal.open();
    await returnToPage(wrapper);

    expect(api.readsOf(entryPath)).toBe(2);
  });

  it('retries an unavailable script source once when its modal opens beside the report', async () => {
    const api = createReviewApi(detail());
    api.failNextRead();
    const wrapper = createWrapper(new Map());
    const source = renderHook(() => useReviewSubmissionEntry(submissionId, entryId, 'analysis').error, { wrapper });
    await waitFor(() => expect(source.result.current?.status).toBe(503));
    await entryModal(wrapper).open();
    expect(api.readsOf(entryPath)).toBe(2);
    expect(source.result.current).toBeUndefined();
  });

  it('retries for a modal opened while the report is still reading', async () => {
    const api = createReviewApi(detail());
    api.failNextRead();
    const wrapper = createWrapper(new Map(), 1);
    renderHook(() => useReviewSubmissionEntry(submissionId, entryId, 'analysis'), { wrapper });
    await entryModal(wrapper).open();
    expect(api.readsOf(entryPath)).toBe(2);
  });

  it.each(['source first', 'modal first', 'together'])('shares an entry across comments and modal (%s)', async (order) => {
    const api = createReviewApi(detail());
    const wrapper = createWrapper(new Map());
    const modal = entryModal(wrapper);
    if (order === 'modal first') await modal.open();
    const reader = renderHook(() => useReviewSubmissionEntry(submissionId, entryId, 'analysis').data, { wrapper });
    if (order === 'together') await modal.open();
    await waitFor(() => expect(reader.result.current?.entryId).toBe(entryId));
    if (order === 'source first') await modal.open();

    expect(api.readsOf(entryPath)).toBe(1);
  });
});

describe('review initial section loading', () => {
  it('refreshes only metadata on returning to an already seeded submission', async () => {
    const api = createReviewApi(detail([entriesPage(41, 40)]), detail());
    const wrapper = createWrapper(new Map());
    (await showSubmission(wrapper)).unmount();
    await showSubmission(wrapper);
    await waitFor(() => expect(api.detailReads()).toEqual([`${detailPath}?include=initial-sections`, detailPath]));
    const entries = renderHook(() => useReviewSectionPage(submissionId, 'entries'), { wrapper });
    await waitFor(() => expect(entries.result.current.page?.total).toBe(41));
    expect(api.sectionReads()).toEqual([]);
  });

  it('asks for bundled first pages on the first read and reuses them without a section read', async () => {
    const section = entriesPage(41, 40);
    const api = createReviewApi(detail([section]), detail());
    const wrapper = createWrapper(new Map());
    await showSubmission(wrapper);

    const entries = renderHook(() => useReviewSectionPage(submissionId, 'entries'), { wrapper });

    await waitFor(() => expect(entries.result.current.page).toEqual(section));
    expect(api.detailReads()).toEqual([`${detailPath}?include=initial-sections`]);
    expect(api.sectionReads()).toEqual([]);
  });

  it('refreshes only metadata afterwards and pages on from the bundled page', async () => {
    const section = entriesPage(41, 40);
    const api = createReviewApi(detail([section]), detail());
    const wrapper = createWrapper(new Map());
    const submission = await showSubmission(wrapper);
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
      const entries = useReviewSectionPage(submissionId, 'entries', { enabled: Boolean(submission.data) });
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
    await showSubmission(wrapper);

    await showSection(wrapper, { kind: 'readme' });

    expect(api.sectionReads()).toEqual([`${sectionPath}?section=readme`]);
  });
});
