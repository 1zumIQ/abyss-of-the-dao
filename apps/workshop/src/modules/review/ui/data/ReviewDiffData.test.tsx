/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';

import type {
  ReviewDiffDataTransportV1,
  ReviewDiffMetadataTransportV1,
} from '@/modules/review/domain';

import { ReviewDiffData } from './ReviewDiffData';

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
const diff: ReviewDiffDataTransportV1 = {
  ...metadata,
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

describe('ReviewDiffData', () => {
  it('loads the complete diff only after expansion and renders the resulting content', async () => {
    mocks.getReviewSubmissionDiff.mockResolvedValue(diff);
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <ReviewDiffData metadata={metadata} submissionId={submissionId} />
      </SWRConfig>,
    );

    expect(screen.getByRole('button', { name: "View complete diff" })).toBeInTheDocument();
    expect(screen.queryByText('/displayName')).not.toBeInTheDocument();
    expect(mocks.getReviewSubmissionDiff).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: "View complete diff" }));

    expect(await screen.findByRole('tab', { name: /Work information/ui })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Entry/ui })).toBeInTheDocument();
    expect(screen.getByText('/displayName')).toBeInTheDocument();
    expect(mocks.getReviewSubmissionDiff).toHaveBeenCalledWith(submissionId);
  });
});
