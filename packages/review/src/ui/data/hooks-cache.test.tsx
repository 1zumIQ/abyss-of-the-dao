/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  SWRConfig,
  type Cache,
} from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReviewSubmissionSectionTransport } from '@daoyuan/review/domain';
import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';

import { useReviewSubmission, useReviewSubmissionSection } from './hooks';
import { useReviewSectionPage } from './use-review-section-page';

const mocks = vi.hoisted(() => ({
  getReviewSubmissionSection: vi.fn(),
  getReviewSubmission: vi.fn(),
}));

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  getReviewSubmissionSection: mocks.getReviewSubmissionSection,
  getReviewSubmission: mocks.getReviewSubmission,
}));

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
function createWrapper(cache: Cache) {
  return function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return (
      <SWRConfig value={{ dedupingInterval: 1, provider: () => cache }}>
        {children}
      </SWRConfig>
    );
  };
}

beforeEach(() => {
  // Section pages are recorded per history entry; every test starts on a fresh one.
  window.history.replaceState(null, '', window.location.href);
  mocks.getReviewSubmission.mockReset();
  mocks.getReviewSubmissionSection.mockReset();
  mocks.getReviewSubmissionSection.mockImplementation(async (_id, query) => ({
    kind: query.kind,
  } as ReviewSubmissionSectionTransport));
});

describe('useReviewSubmissionSection', () => {
  it('reuses frozen section snapshots when returning to an earlier chip', async () => {
    const wrapper = createWrapper(new Map());
    const packageView = renderHook(
      () => useReviewSubmissionSection(submissionId, { kind: 'package' }),
      { wrapper },
    );
    await waitFor(() => expect(packageView.result.current.data?.kind).toBe('package'));
    packageView.unmount();
    await new Promise((resolve) => setTimeout(resolve, 5));

    const relationsView = renderHook(
      () => useReviewSubmissionSection(submissionId, {
        kind: 'relations',
        offset: 0,
      }),
      { wrapper },
    );
    await waitFor(() => expect(relationsView.result.current.data?.kind).toBe('relations'));
    relationsView.unmount();
    await new Promise((resolve) => setTimeout(resolve, 5));

    const revisit = renderHook(
      () => useReviewSubmissionSection(submissionId, { kind: 'package' }),
      { wrapper },
    );
    await waitFor(() => expect(revisit.result.current.data?.kind).toBe('package'));
    act(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(mocks.getReviewSubmissionSection).toHaveBeenCalledTimes(2);
    await act(async () => {
      await revisit.result.current.mutate();
    });
    expect(mocks.getReviewSubmissionSection).toHaveBeenCalledTimes(3);
  });
});


describe('review initial section loading', () => {
  it('reuses bundled first pages and refreshes only metadata afterwards', async () => {
    const cache = new Map();
    const wrapper = createWrapper(cache);
    const section = { kind: 'entries' as const, items: [], total: 41, nextOffset: 40 };
    mocks.getReviewSubmission.mockResolvedValueOnce({ initialSections: [section] })
      .mockResolvedValue({});
    const detail = renderHook(() => useReviewSubmission(submissionId), { wrapper });
    await waitFor(() => expect(detail.result.current.data).toBeDefined());
    expect(mocks.getReviewSubmission).toHaveBeenLastCalledWith(submissionId, {
      includeInitialSections: true,
    });
    const entries = renderHook(() => useReviewSectionPage(submissionId, 'entries'), { wrapper });
    await waitFor(() => expect(entries.result.current.page).toEqual(section));
    expect(mocks.getReviewSubmissionSection).not.toHaveBeenCalled();
    await act(async () => { await detail.result.current.mutate(); });
    expect(mocks.getReviewSubmission).toHaveBeenLastCalledWith(submissionId, {
      includeInitialSections: false,
    });
    expect(entries.result.current.page).toEqual(section);
    act(() => entries.result.current.onNext());
    await waitFor(() => expect(mocks.getReviewSubmissionSection).toHaveBeenCalledWith(
      submissionId, { kind: 'entries', offset: 40 },
    ));
  });

  it('seeds pages in the current actor scope and bootstraps again after an actor change', async () => {
    let scopeKey = 'actor-a';
    const wrapper = ({ children }: Readonly<{ children: ReactNode }>) => (
      <WorkshopDataProvider scopeKey={scopeKey}>{children}</WorkshopDataProvider>
    );
    const section = { kind: 'entries' as const, items: [], total: 1, nextOffset: null };
    mocks.getReviewSubmission.mockResolvedValueOnce({ initialSections: [section] })
      .mockResolvedValue({ initialSections: [{ ...section, total: 2 }] });
    const view = renderHook(() => {
      const detail = useReviewSubmission(submissionId);
      const entries = useReviewSectionPage(submissionId, 'entries', Boolean(detail.data));
      return { detail, entries };
    }, { wrapper });
    await waitFor(() => expect(view.result.current.entries.page?.total).toBe(1));
    scopeKey = 'actor-b';
    view.rerender();
    await waitFor(() => expect(view.result.current.entries.page?.total).toBe(2));
    expect(mocks.getReviewSubmissionSection).not.toHaveBeenCalled();
    expect(mocks.getReviewSubmission).toHaveBeenCalledTimes(2);
    expect(mocks.getReviewSubmission).toHaveBeenLastCalledWith(submissionId, { includeInitialSections: true });
  });

  it('loads sections when detail has no initial bundle', async () => {
    const wrapper = createWrapper(new Map());
    mocks.getReviewSubmission.mockResolvedValue({});
    const detail = renderHook(() => useReviewSubmission(submissionId), { wrapper });
    await waitFor(() => expect(detail.result.current.data).toBeDefined());
    const readme = renderHook(() => useReviewSubmissionSection(submissionId, { kind: 'readme' }), { wrapper });
    await waitFor(() => expect(readme.result.current.data?.kind).toBe('readme'));
    expect(mocks.getReviewSubmissionSection).toHaveBeenCalledWith(submissionId, { kind: 'readme' });
  });
});
