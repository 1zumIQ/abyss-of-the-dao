/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  SWRConfig,
  type Cache,
  type Middleware,
  type SWRConfiguration,
} from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReviewSubmissionSectionTransportV1 } from '@/modules/review/domain';

import { useReviewSubmissionSection } from './hooks';

const mocks = vi.hoisted(() => ({
  getReviewSubmissionSection: vi.fn(),
}));

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  getReviewSubmissionSection: mocks.getReviewSubmissionSection,
}));

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
let observedConfiguration: SWRConfiguration | undefined;

const observeConfiguration: Middleware = (useSWRNext) => (
  key,
  fetcher,
  configuration,
) => {
  const response = useSWRNext(key, fetcher, configuration);
  observedConfiguration = configuration;
  return response;
};

function createWrapper(cache: Cache) {
  return function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return (
      <SWRConfig value={{ dedupingInterval: 1, provider: () => cache }}>
        <SWRConfig value={{ use: [observeConfiguration] }}>
          {children}
        </SWRConfig>
      </SWRConfig>
    );
  };
}

beforeEach(() => {
  observedConfiguration = undefined;
  mocks.getReviewSubmissionSection.mockReset();
  mocks.getReviewSubmissionSection.mockImplementation(async (_id, query) => ({
    kind: query.kind,
  } as ReviewSubmissionSectionTransportV1));
});

describe('useReviewSubmissionSection', () => {
  it('reuses frozen section snapshots when returning to an earlier chip', async () => {
    const wrapper = createWrapper(new Map());
    const packageView = renderHook(
      () => useReviewSubmissionSection(submissionId, { kind: 'package' }),
      { wrapper },
    );
    await waitFor(() => expect(packageView.result.current.data?.kind).toBe('package'));
    expect(observedConfiguration).toMatchObject({
      refreshInterval: 0,
      revalidateIfStale: false,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    });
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
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(mocks.getReviewSubmissionSection).toHaveBeenCalledTimes(2);
    await act(async () => {
      await revisit.result.current.mutate();
    });
    expect(mocks.getReviewSubmissionSection).toHaveBeenCalledTimes(3);
  });
});
