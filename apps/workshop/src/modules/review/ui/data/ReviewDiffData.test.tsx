/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  ReviewDiffDataTransportV1,
  ReviewDiffMetadataTransportV1,
} from '@/modules/review/domain';

import { ReviewDiffData } from './ReviewDiffData';

const mocks = vi.hoisted(() => ({
  enabled: vi.fn(),
  mutate: vi.fn(),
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

vi.mock('./hooks', () => ({
  useReviewSubmissionDiff: (_submissionId: string, enabled: boolean) => {
    mocks.enabled(enabled);
    return {
      data: enabled ? diff : undefined,
      error: undefined,
      isLoading: false,
      mutate: mocks.mutate,
    };
  },
}));

describe('ReviewDiffData', () => {
  it('keeps the overview bounded until explicitly requested, then renders stable deep links', () => {
    render(<ReviewDiffData metadata={metadata} submissionId={submissionId} />);

    expect(screen.getByRole('button', { name: '查看完整差异' })).toBeInTheDocument();
    expect(screen.queryByText('/displayName')).not.toBeInTheDocument();
    expect(mocks.enabled).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByRole('button', { name: '查看完整差异' }));

    expect(screen.getByText('/displayName')).toBeInTheDocument();
    expect(mocks.enabled).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('link', { name: '打开本次提交内容' })).toHaveAttribute(
      'href',
      expect.stringContaining(`section=entry&entryId=${entryId}`),
    );
    expect(screen.getByRole('link', {
      name: `${entryId} 相关内容`,
    })).toHaveAttribute(
      'href',
      `#review-diff-entry-${entryId}`,
    );
  });
});
