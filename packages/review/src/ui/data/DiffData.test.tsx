/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import type { ReviewDiffDataTransport } from '@daoyuan/domain/content-diff';
import type { ReviewDiffMetadataTransportV1 } from '@daoyuan/review/domain';

import { DiffData } from './DiffData';

const mocks = vi.hoisted(() => ({
  getReviewSubmissionDiff: vi.fn(),
}));

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';
const currentPackage = {
  type: 'mod' as const,
  id: `mod:pub_v1_${'a'.repeat(32)}.snow`,
  name: `pub_v1_${'a'.repeat(32)}.snow`,
  version: '1.0.0',
  displayName: 'Snow',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
};
const summary = {
  packageFieldChanges: 1,
  relationChanges: 0,
  entryChanges: 1,
  assetChanges: 0,
  textFileChanges: 0,
};
const metadata: ReviewDiffMetadataTransportV1 = {
  isInitialRelease: true,
  baselinePackage: null,
  currentPackage,
  summary,
};
const diff: ReviewDiffDataTransport = {
  ...metadata,
  contentVersion: 2,
  packageChanges: [{
    kind: 'added',
    pointer: '/displayName',
    after: 'Snow',
  }],
  relationChanges: [],
  entryChanges: [{
    kind: 'added',
    entryId,
    afterType: 'worldbook',
    afterIndex: 0,
  }],
  assetChanges: [],
  readmeChange: null,
  styleChanges: [],
  sections: {
    packageChanges: { totalCount: 1, visibleCount: 1, truncated: false },
    relationChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    entryChanges: { totalCount: 1, visibleCount: 1, truncated: false },
    entryFieldChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    valueChanges: { totalCount: 1, visibleCount: 1, truncated: false },
    assetChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    styleChanges: { totalCount: 0, visibleCount: 0, truncated: false },
  },
};

vi.mock('./client', async (importOriginal) => ({
  ...await importOriginal<typeof import('./client')>(),
  getReviewSubmissionDiff: mocks.getReviewSubmissionDiff,
}));

describe('DiffData', () => {
  it('loads the complete diff on expansion and recovers a failed read without losing the summary', async () => {
    const failureId = 'adaba7e9-acea-430e-a6f3-f56364f52f0d';
    mocks.getReviewSubmissionDiff
      .mockRejectedValueOnce(new WorkshopDataError(
        'http',
        'Private provider detail',
        503,
        'SERVICE_UNAVAILABLE',
        null,
        failureId,
      ))
      .mockResolvedValue(diff);
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
        <DiffData metadata={metadata} submissionId={submissionId} />
      </SWRConfig>,
    );

    expect(screen.queryByText('/displayName')).not.toBeInTheDocument();
    expect(mocks.getReviewSubmissionDiff).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'View complete diff' }));

    expect(await screen.findByRole('heading', { name: /unavailable/u }))
      .toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /summary/u })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/report it with this page's link/u);
    fireEvent.click(screen.getByText('Diagnostics · copy for support'));
    expect(screen.getByText(/Diagnostic ID:/u)).toHaveTextContent(failureId);
    expect(screen.getByText(/Error code/u)).toHaveTextContent('SERVICE_UNAVAILABLE');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('tab', { name: /Work information/ui })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Entry/ui })).toBeInTheDocument();
    expect(screen.getByText('/displayName')).toBeInTheDocument();
    expect(mocks.getReviewSubmissionDiff).toHaveBeenCalledWith(submissionId);
  });

  it('keeps the summary instead of rendering a complete diff for a different version', async () => {
    mocks.getReviewSubmissionDiff.mockResolvedValue({
      ...diff,
      currentPackage: { ...currentPackage, version: '2.0.0' },
    });
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <DiffData metadata={metadata} submissionId={submissionId} />
      </SWRConfig>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'View complete diff' }));

    expect(await screen.findByRole('heading', { name: /needs to refresh/u }))
      .toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /summary/u })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Diagnostics · copy for support'));
    expect(screen.getByText(/REVIEW_DATA_INTEGRITY_FAILED/u)).toBeVisible();
  });
});
